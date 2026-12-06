import {
  IMPORT_JOB_ATTEMPTS,
  IMPORT_RUN_TIMEOUT_SECONDS,
  IMPORT_VISIBILITY_TIMEOUT_SECONDS,
} from "@foodie/shared";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { describe, expect, it } from "vitest";
import { FoodieStack, type FoodieStackProps } from "./foodie-stack";

// The synthesized stack, with stand-ins for the API bundle and the worker image so the test
// needs neither esbuild output nor Docker nor AWS credentials.

// Ids of the managed CachingDisabled cache policy and AllViewerExceptHostHeader request policy.
const CACHING_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad";
const ALL_VIEWER_EXCEPT_HOST_HEADER = "b689b0a8-53d0-40ab-baf2-68738e2966ac";

function synth(settings: FoodieStackProps["settings"] = {}) {
  const app = new App();
  const stack = new FoodieStack(app, "FoodieStack", {
    account: "123456789012",
    settings,
    gitCommit: "abc123",
    apiCode: lambda.Code.fromInline("export const handler = async () => {};"),
    workerCode: (scope) =>
      lambda.DockerImageCode.fromEcr(ecr.Repository.fromRepositoryName(scope, "Repo", "worker")),
  });
  return { stack, template: Template.fromStack(stack) };
}

const { stack, template } = synth({
  DATABASE_URL: "postgres://db",
  BETTER_AUTH_SECRET: "auth-secret",
  ORIGIN_SECRET: "origin-secret",
  FREE_FEATURES: "",
});

function logicalId(type: string, props: Record<string, unknown>): string {
  const ids = Object.keys(template.findResources(type, { Properties: props }));
  expect(ids).toHaveLength(1);
  return ids[0] as string;
}

const apiId = logicalId("AWS::Lambda::Function", { Architectures: ["arm64"] });
const workerId = logicalId("AWS::Lambda::Function", { PackageType: "Image" });
const queueId = logicalId("AWS::SQS::Queue", { RedrivePolicy: Match.anyValue() });
const deadLetterQueueId = logicalId("AWS::SQS::Queue", { RedrivePolicy: Match.absent() });

describe("FoodieStack", () => {
  it("lives in eu-north-1", () => {
    expect(stack.region).toBe("eu-north-1");
  });

  it("runs the API on Node 24 arm64 with a 5-minute timeout", () => {
    const api = template.toJSON().Resources[apiId].Properties;
    expect(api.Runtime).toBe("nodejs24.x");
    expect(api.Architectures).toEqual(["arm64"]);
    expect(api.Timeout).toBe(300);
  });

  it("serves the API through a streaming Function URL without IAM auth", () => {
    template.hasResourceProperties("AWS::Lambda::Url", {
      TargetFunctionArn: { "Fn::GetAtt": [apiId, "Arn"] },
      InvokeMode: "RESPONSE_STREAM",
      AuthType: "NONE",
    });
  });

  it("passes the set settings to the API, the queue URL and the commit, and leaves empty ones off", () => {
    const env = template.toJSON().Resources[apiId].Properties.Environment.Variables;
    expect(env).toMatchObject({
      DATABASE_URL: "postgres://db",
      BETTER_AUTH_SECRET: "auth-secret",
      ORIGIN_SECRET: "origin-secret",
      NODE_ENV: "production",
      GIT_COMMIT: "abc123",
      IMPORT_QUEUE_URL: { Ref: queueId },
    });
    expect(env).not.toHaveProperty("FREE_FEATURES");
    expect(env).not.toHaveProperty("OPENROUTER_API_KEY");
  });

  it("refuses DATABASE_URL without BETTER_AUTH_SECRET", () => {
    expect(() => synth({ DATABASE_URL: "postgres://db" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("puts CloudFront in front without caching, sending the origin secret, waiting 60 s", () => {
    template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: {
        DefaultCacheBehavior: Match.objectLike({
          CachePolicyId: CACHING_DISABLED,
          OriginRequestPolicyId: ALL_VIEWER_EXCEPT_HOST_HEADER,
          AllowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
        }),
        Origins: [
          Match.objectLike({
            OriginCustomHeaders: [{ HeaderName: "x-origin-secret", HeaderValue: "origin-secret" }],
            CustomOriginConfig: Match.objectLike({ OriginReadTimeout: 60 }),
          }),
        ],
      },
    });
  });

  it("sends no origin header while ORIGIN_SECRET is unset", () => {
    synth().template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: { Origins: [Match.objectLike({ OriginCustomHeaders: Match.absent() })] },
    });
  });

  it("runs the worker from an image with a 5-minute timeout and room for a download", () => {
    const worker = template.toJSON().Resources[workerId].Properties;
    expect(worker.Timeout).toBe(IMPORT_RUN_TIMEOUT_SECONDS);
    expect(worker.EphemeralStorage.Size).toBeGreaterThanOrEqual(1024);
    expect(worker.Environment.Variables).toMatchObject({
      DATABASE_URL: "postgres://db",
      SENTRY_ENVIRONMENT: "worker",
      GIT_COMMIT: "abc123",
    });
    expect(worker.Environment.Variables).not.toHaveProperty("BETTER_AUTH_SECRET");
  });

  it("keeps a job invisible longer than the worker runs and dead-letters it after 3 receives", () => {
    const resources = template.toJSON().Resources;
    const queue = resources[queueId].Properties;
    // The API's retry window is built from these same values (ADR 0067 §3).
    expect(IMPORT_RUN_TIMEOUT_SECONDS).toBe(300);
    expect(IMPORT_JOB_ATTEMPTS).toBe(3);
    expect(queue.VisibilityTimeout).toBe(IMPORT_VISIBILITY_TIMEOUT_SECONDS);
    expect(queue.VisibilityTimeout).toBeGreaterThan(IMPORT_RUN_TIMEOUT_SECONDS);
    expect(queue.RedrivePolicy).toEqual({
      deadLetterTargetArn: { "Fn::GetAtt": [deadLetterQueueId, "Arn"] },
      maxReceiveCount: IMPORT_JOB_ATTEMPTS,
    });
    expect(queue.SqsManagedSseEnabled).toBe(true);
    const deadLetterQueue = resources[deadLetterQueueId].Properties;
    expect(deadLetterQueue.MessageRetentionPeriod).toBe(14 * 24 * 60 * 60);
    expect(deadLetterQueue.SqsManagedSseEnabled).toBe(true);
  });

  it("feeds the worker one job at a time, retrying only failed ones, at most 2 at once", () => {
    template.hasResourceProperties("AWS::Lambda::EventSourceMapping", {
      EventSourceArn: { "Fn::GetAtt": [queueId, "Arn"] },
      FunctionName: { Ref: workerId },
      BatchSize: 1,
      FunctionResponseTypes: ["ReportBatchItemFailures"],
      ScalingConfig: { MaximumConcurrency: 2 },
    });
  });

  it("lets the API only send messages to the main queue", () => {
    const apiRole = template.toJSON().Resources[apiId].Properties.Role["Fn::GetAtt"][0];
    const policies = Object.values(
      template.findResources("AWS::IAM::Policy", {
        Properties: { Roles: Match.arrayWith([{ Ref: apiRole }]) },
      }),
    );
    const statements = policies.flatMap(
      (policy) =>
        (policy as { Properties: { PolicyDocument: { Statement: unknown[] } } }).Properties
          .PolicyDocument.Statement,
    );
    expect(statements).toEqual([
      {
        Effect: "Allow",
        Action: "sqs:SendMessage",
        Resource: { "Fn::GetAtt": [queueId, "Arn"] },
      },
    ]);
  });

  it("keeps logs for 30 days", () => {
    const groups = Object.values(template.findResources("AWS::Logs::LogGroup"));
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      expect(
        (group as { Properties: { RetentionInDays: number } }).Properties.RetentionInDays,
      ).toBe(30);
    }
  });

  it("outputs the API address and the queue URLs", () => {
    template.hasOutput("ApiUrl", {
      Value: { "Fn::Join": ["", ["https://", Match.anyValue()]] },
    });
    for (const name of ["ImportQueueUrl", "DeadLetterQueueUrl"]) {
      template.hasOutput(name, {});
    }
  });
});
