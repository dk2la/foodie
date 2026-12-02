# TypeScript everywhere, one monorepo

The mobile app, API, import worker and site are written in TypeScript in a single repository (pnpm workspaces + Turborepo). Go was considered for the backend but rejected: Claude writes the code while the project owner learns and reviews, so one language beats two. Also, Zod schemas and pure logic (Servings scaling, Nutrition, Shopping List aggregation) are needed both offline on the phone and on the server; in one language that is a single module in `packages/shared`.

## Consequences

- Typed API client via Hono RPC, no OpenAPI code generation.
