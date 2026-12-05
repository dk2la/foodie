# Foodie App

A recipe app for iOS and Android: catalog, personal recipes, cooking mode, meal plan, shopping list, AI features behind a subscription (RevenueCat entitlement `pro`). TypeScript monorepo (pnpm + Turborepo): Expo app, Hono API and import worker on AWS Lambda (CDK in `infra/`, deploy: `docs/deploy.md`), Postgres (Neon) via Drizzle.

Requirements: `docs/PRD.md`. Plan: `docs/ROADMAP.md`. Decisions: `docs/adr/`. Terms: `GLOSSARY.md` — use its terms in code and talk. A new architectural decision gets a new ADR.

## Talking to the owner

Answer in the language the owner writes in.
Keep replies short and plain: a sentence or two. Go longer only when the owner asks for detail or it really matters (a crash, data loss, security, money). Offer a long write-up as a page instead of pasting it into the chat.
Be extremely concise. Sacrifice grammar for the sake of concision.

## Code

Code, comments, commit messages and branch names are in English, even when the conversation is not. Docs (`docs/`, `GLOSSARY.md`) are in English too.

## Git

Branches: `master` (stable, every push releases) ← `develop` ← work branches named `feat/<feature-or-idea>` or `debug/<problem>`.
Claude may commit, push, open PRs into `develop` and merge them once CI is green. Pushing to `develop` needs no asking.
Claude never merges into `master`. The furthest step is opening the PR `develop` → `master`; the owner merges it.
No force push.
A PR `develop` → `master` lists `Closes #N` for every issue it finishes.
Only the mobile app has a version: `version` in `apps/mobile/app.config.ts`. The API is not versioned; a deploy is identified by its git commit.
A PR `develop` → `master` that changes the mobile app bumps it (own commit "Set the version to X.Y.Z", patch bump unless told otherwise). Any other PR (API, docs, CLAUDE.md, CI) leaves it alone.

## CI

The repository is public, so CI runs on GitHub-hosted runners (`ubuntu-latest`) for lint, typecheck, tests and security; iOS and Android builds run on EAS Build servers. Never set up the owner's Mac as a self-hosted runner, and don't use it for native builds or simulator runs: CI is where changes are proven.
Locally Claude may run only quick checks (Biome, `tsc`, Vitest) before pushing.
Public repo: never commit secrets or `.env` files; every key, token and credential is stored as a GitHub Actions secret and reaches code only through GitHub Actions workflows (`${{ secrets.NAME }}`); a workflow that starts an EAS build passes the build the secrets it needs. Never hardcode a key or keep one in a local file. Workflows don't use `pull_request_target` or expose secrets to PRs from forks.
