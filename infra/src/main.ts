import { App } from "aws-cdk-lib";
import { FoodieStack } from "./foodie-stack";

// The CDK app (ADR 0067). Settings come from this process's environment, which the deploy
// workflow fills from GitHub secrets and variables; see ./env.ts.

const app = new App();
new FoodieStack(app, "FoodieStack", {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  settings: process.env,
  gitCommit: process.env.GIT_COMMIT || undefined,
});
