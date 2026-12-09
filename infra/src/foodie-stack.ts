import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import {
  IMPORT_JOB_ATTEMPTS,
  IMPORT_RUN_TIMEOUT_SECONDS,
  IMPORT_VISIBILITY_TIMEOUT_SECONDS,
} from "@foodie/shared";
import { CfnOutput, Duration, RemovalPolicy, Size, Stack } from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";
import { API_ENV_NAMES, checkApiEnv, type Env, pickEnv, WORKER_ENV_NAMES } from "./env";

/** The AWS project's Region; every regional resource lives here (CloudFront is global). */
export const REGION = "eu-north-1";

/** The repository root, the source of the API bundle and the worker image's build context. */
function repoRoot(): string {
  return path.resolve(__dirname, "../..");
}

export type FoodieStackProps = {
  /** The AWS account; CDK_DEFAULT_ACCOUNT in the app. */
  account?: string;
  /** Where the runtime settings are read from; process.env in the app. */
  settings: Env;
  /** The git commit being deployed, reported by `/health`, logs and Sentry. */
  gitCommit?: string;
  /** Stand-in for the bundled API code, so tests synthesize without bundling. */
  apiCode?: lambda.Code;
  /** Stand-in for the worker image, so tests synthesize without Docker. */
  workerCode?: (scope: Construct) => lambda.DockerImageCode;
};

/**
 * The whole backend (ADR 0067): the API Lambda behind a streaming Function URL and CloudFront,
 * the AI Import queue with its dead-letter queue, and the import worker Lambda consuming it.
 */
export class FoodieStack extends Stack {
  constructor(scope: Construct, id: string, props: FoodieStackProps) {
    super(scope, id, { env: { account: props.account, region: REGION } });
    const { settings, gitCommit } = props;
    checkApiEnv(settings);
    const shared: Record<string, string> = { NODE_ENV: "production" };
    if (gitCommit) shared.GIT_COMMIT = gitCommit;

    // AI Import jobs (#169). A message is one job id; the visibility timeout is above the
    // worker's 5-minute timeout, and a job that fails 3 deliveries goes to the dead-letter queue.
    // The API's retry window comes from the same constants (ADR 0067 §3).
    const deadLetterQueue = new sqs.Queue(this, "ImportDeadLetterQueue", {
      retentionPeriod: Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    });
    const importQueue = new sqs.Queue(this, "ImportQueue", {
      visibilityTimeout: Duration.seconds(IMPORT_VISIBILITY_TIMEOUT_SECONDS),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: IMPORT_JOB_ATTEMPTS },
    });

    // The API (#164): one request per instance, so one database connection (dbMax 1).
    const apiProps = {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 1024,
      timeout: Duration.minutes(5),
      logGroup: monthLogGroup(this, "ApiLogs"),
      environment: {
        ...pickEnv(settings, API_ENV_NAMES),
        ...shared,
        IMPORT_QUEUE_URL: importQueue.queueUrl,
        NODE_OPTIONS: "--enable-source-maps",
      },
    };
    const api = props.apiCode
      ? new lambda.Function(this, "Api", {
          ...apiProps,
          code: props.apiCode,
          handler: "index.handler",
        })
      : new nodejs.NodejsFunction(this, "Api", {
          ...apiProps,
          entry: path.join(repoRoot(), "apps/api/src/lambda.ts"),
          handler: "handler",
          projectRoot: repoRoot(),
          depsLockFilePath: path.join(repoRoot(), "pnpm-lock.yaml"),
          bundling: apiBundling(),
        });
    // The API only starts jobs: it may send to the main queue and nothing else.
    importQueue.grant(api, "sqs:SendMessage");

    // Streaming, so Nutritionist replies arrive in parts (ADR 0043). Auth NONE: CloudFront's
    // origin header, checked by the app, keeps it behind the distribution (#166).
    const functionUrl = api.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      invokeMode: lambda.InvokeMode.RESPONSE_STREAM,
    });

    const originSecret = settings.ORIGIN_SECRET;
    const distribution = new cloudfront.Distribution(this, "ApiDistribution", {
      comment: "Foodie API",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: new origins.FunctionUrlOrigin(functionUrl, {
          // Slow first tokens must not cut a streamed reply.
          readTimeout: Duration.seconds(60),
          customHeaders: originSecret ? { "x-origin-secret": originSecret } : undefined,
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
    });

    // The import worker (#169): an image with yt-dlp and ffmpeg, built natively on x86_64 CI.
    // Images go to the CDK bootstrap asset repository (see docs/deploy.md for their cleanup).
    const worker = new lambda.DockerImageFunction(this, "Worker", {
      code:
        props.workerCode?.(this) ??
        lambda.DockerImageCode.fromImageAsset(repoRoot(), {
          file: "apps/worker/Dockerfile",
          platform: Platform.LINUX_AMD64,
          buildArgs: gitCommit ? { GIT_COMMIT: gitCommit } : {},
          exclude: ["**/cdk.out", "**/node_modules", ".git", ".claude"],
        }),
      architecture: lambda.Architecture.X86_64,
      memorySize: 2048,
      timeout: Duration.seconds(IMPORT_RUN_TIMEOUT_SECONDS),
      // A 50 MB download plus its conversion, in /tmp.
      ephemeralStorageSize: Size.mebibytes(1024),
      logGroup: monthLogGroup(this, "WorkerLogs"),
      environment: {
        ...pickEnv(settings, WORKER_ENV_NAMES),
        ...shared,
        SENTRY_ENVIRONMENT: "worker",
      },
    });
    // One job per invocation; only failed messages are retried; at most 2 jobs at once so a
    // burst cannot overload Neon or OpenRouter.
    worker.addEventSource(
      new SqsEventSource(importQueue, {
        batchSize: 1,
        reportBatchItemFailures: true,
        maxConcurrency: 2,
      }),
    );

    new CfnOutput(this, "ApiUrl", { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, "ImportQueueUrl", { value: importQueue.queueUrl });
    new CfnOutput(this, "DeadLetterQueueUrl", { value: deadLetterQueue.queueUrl });
  }
}

function monthLogGroup(scope: Construct, id: string): logs.LogGroup {
  return new logs.LogGroup(scope, id, {
    retention: logs.RetentionDays.ONE_MONTH,
    removalPolicy: RemovalPolicy.DESTROY,
  });
}

/**
 * esbuild bundles the API into one ESM file. `sharp` is native, so it stays out of the bundle
 * and is installed next to it for the Lambda's platform (linux arm64, glibc), at the version the
 * API resolves locally.
 */
function apiBundling(): nodejs.BundlingOptions {
  // sharp does not export its package.json, so read it next to the resolved entry.
  const sharpEntry = createRequire(path.join(repoRoot(), "apps/api/package.json")).resolve("sharp");
  const marker = path.join("node_modules", "sharp");
  const sharpDir = sharpEntry.slice(0, sharpEntry.lastIndexOf(marker) + marker.length);
  const sharpVersion: string = JSON.parse(
    readFileSync(path.join(sharpDir, "package.json"), "utf8"),
  ).version;
  return {
    format: nodejs.OutputFormat.ESM,
    target: "node24",
    mainFields: ["module", "main"],
    minify: true,
    sourceMap: true,
    sourcesContent: false,
    // CommonJS dependencies inside the ESM bundle still call require.
    banner:
      "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    externalModules: ["@aws-sdk/*", "sharp"],
    commandHooks: {
      beforeBundling: () => [],
      beforeInstall: () => [],
      afterBundling: (_inputDir, outputDir) => [
        // --prefix keeps npm from walking up to the repository's own package.json.
        `npm install --prefix "${outputDir}" --no-package-lock --no-audit --no-fund --os=linux --cpu=arm64 --libc=glibc sharp@${sharpVersion}`,
        // The WebAssembly fallback is never used next to the native build.
        `rm -rf "${outputDir}/node_modules/@img/sharp-wasm32"`,
      ],
    },
  };
}
