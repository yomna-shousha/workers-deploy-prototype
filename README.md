# Workers Deploy Prototype

A monorepo deployment setup for Cloudflare Workers using **Worker Previews** for staging/branch testing and **`wrangler deploy`** for production.

## How it works

**One Worker. No Wrangler environments.** Production config lives on the Worker in your Wrangler config file. Preview and staging config lives in the `previews` block of the same file.

### Branches

| Branch | What happens | Command |
|---|---|---|
| `staging` | Default branch. PRs target this. Merges update the staging preview. | `wrangler preview --name staging` |
| `feature/*` | Feature branches off `staging`. PRs get preview URLs posted as comments. | `wrangler preview` |
| `main` | Protected. Only select people can merge. Merges deploy to production. | `wrangler deploy` |

### Flow

```
feature/new-hero ──PR──→ staging ──PR──→ main
       │                    │               │
  wrangler preview    wrangler preview   wrangler deploy
       │              --name staging         │
       ▼                    ▼               ▼
  feature-new-hero.     staging.        production
  preview.example.com   preview.example.com   example.com
  (staging config)      (staging config)    (prod config)
```

1. Developer creates `feature/new-hero` off `staging`, opens PR against `staging`
2. GitHub Actions runs `wrangler preview` → preview URL posted as PR comment
3. Team reviews, QA checks the preview URL
4. PR merges into `staging` → GitHub Actions runs `wrangler preview --name staging` → staging preview updated
5. When ready for production, someone opens PR from `staging` → `main` (protected, few approvers)
6. PR merges into `main` → GitHub Actions runs `wrangler deploy` → production live

### Rollback

Every production deploy creates a version tagged with the commit SHA. You can see which commit each version corresponds to and roll back without rebuilding:

```sh
# List versions — each is tagged with its commit SHA
npx wrangler versions list
#  Version ID     Tag            Message                          Source
#  fa8bbc7d       abc1234        feat: new hero section           Wrangler
#  612ff9f1       def5678        fix: nav alignment               Wrangler
#  54c9686d       789abcd        chore: update deps               Wrangler

# Roll back to a specific commit's version
npx wrangler versions deploy 612ff9f1@100%
```

Rollback is instant (~5s) — no rebuild, no secret re-injection, just a pointer flip to the previous version.

## Setup

### 1. GitHub repo settings

- Set `staging` as the default branch
- Protect `main` — require PR reviews, restrict who can merge
- Optionally protect `staging` too — require PRs, no direct push

### 2. GitHub secrets

| Secret | Value |
|---|---|
| `CF_API_TOKEN` | Cloudflare API token with Workers Scripts:Edit permission |
| `CF_ACCOUNT_ID` | Your Cloudflare account ID |

### 3. Preview secrets (one-time setup)

Preview secrets are shared across all previews. Set them once:

```sh
# From apps/website directory:
npx wrangler preview secret put AUTH_TOKEN
npx wrangler preview secret put WEBHOOK_SECRET
npx wrangler preview secret put THIRD_PARTY_API_KEY
```

Or bulk upload:

```sh
npx wrangler preview secret bulk infra/secrets.staging.json
```

### 4. Production secrets (one-time setup)

```sh
npx wrangler secret put AUTH_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler secret put THIRD_PARTY_API_KEY
```

### 5. Custom domain for previews (optional)

To get preview URLs on your own domain (e.g. `feature-name.preview.example.com`):

```sh
curl --request PUT \
  "https://api.cloudflare.com/client/v4/accounts/{account_id}/workers/domains" \
  --header "Authorization: Bearer {api_token}" \
  --header "Content-Type: application/json" \
  --data '{
    "zone_id": "{zone_id}",
    "hostname": "preview.example.com",
    "service": "my-website",
    "previews_enabled": true
  }'
```

This provisions a wildcard DNS record and SSL cert. Preview URLs become `{branch}.preview.example.com`.

Protect with Cloudflare Access to restrict to your team.

## File structure

```
.github/workflows/
└── cf-workers-deploy.yaml       ← GitHub Actions: preview on PR, staging on merge, deploy on main

apps/website/
├── infra/
│   ├── secrets.production.json  ← Production secret key → vault reference mappings
│   └── secrets.staging.json     ← Staging secret key → vault reference mappings
├── src/
│   └── index.ts                 ← Worker source
├── wrangler.jsonc               ← Production vars on the Worker, staging vars in previews block
├── package.json
└── tsconfig.json

packages/infra/
└── scripts/
    └── cf-deploy.ts             ← Optional: custom deploy script with vault secret resolution
```

## What this replaces

If you were previously using Wrangler environments (`--env staging`, `--env production`), this replaces that pattern:

| Before | After |
|---|---|
| `wrangler deploy --env staging` | `wrangler preview --name staging` |
| `wrangler deploy --env production` | `wrangler deploy` (from `main`) |
| Two or three Workers in your account | One Worker |
| Rebuild + redeploy to roll back | `wrangler versions deploy <old-version>@100%` (~5s, no rebuild) |
| No preview URLs (or slow 14-min builds) | Instant preview URLs per branch |
| No version history, no commit traceability | Every version tagged with commit SHA |
