/**
 * cf-deploy.ts — Deploy script for Cloudflare Workers in a monorepo.
 *
 * Usage:
 *   npx tsx packages/infra/scripts/cf-deploy.ts --app website --mode preview
 *   npx tsx packages/infra/scripts/cf-deploy.ts --app website --mode preview-staging
 *   npx tsx packages/infra/scripts/cf-deploy.ts --app website --mode deploy
 *
 * Modes:
 *   preview          — Creates a preview from the current branch (feature branches).
 *                      Uses staging secrets. Preview name = git branch name.
 *   preview-staging  — Creates/updates the "staging" preview.
 *                      Uses staging secrets. Preview name = "staging".
 *   deploy           — Deploys to production (main branch only).
 *                      Uses production secrets.
 */

import { execSync } from "child_process";
import { join, resolve } from "path";
import { writeFileSync, readFileSync, unlinkSync } from "fs";

// ---------------------------------------------------------------------------
// Parse args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
function getArg(name: string): string | undefined {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : undefined;
}

const app = getArg("app");
const mode = getArg("mode");

if (!app || !mode || !["preview", "preview-staging", "deploy"].includes(mode)) {
	console.error(
		"Usage: cf-deploy.ts --app <name> --mode <preview|preview-staging|deploy>",
	);
	process.exit(1);
}

const root = resolve(process.cwd());
const appDir = join(root, "apps", app);

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

const secretsEnv = mode === "deploy" ? "production" : "staging";
const secretsRefFile = join(appDir, "infra", `secrets.${secretsEnv}.json`);

/**
 * Fetch a single secret value from your secrets manager.
 * Replace this with your actual vault/GCP Secret Manager/AWS Secrets Manager call.
 */
async function fetchSecret(ref: string): Promise<string> {
	// Example: GCP Secret Manager
	// const [version] = await client.accessSecretVersion({ name: ref });
	// return version.payload?.data?.toString() ?? "";

	// Placeholder — replace with your implementation
	const result = execSync(
		`gcloud secrets versions access latest --secret="${ref}" --project="${process.env.GCP_PROJECT}" 2>/dev/null || echo "PLACEHOLDER_${ref}"`,
		{ encoding: "utf-8" },
	).trim();
	return result;
}

async function resolveSecrets(): Promise<string> {
	const secretRefs: Record<string, string> = JSON.parse(
		readFileSync(secretsRefFile, "utf-8"),
	);
	const entries = Object.entries(secretRefs);

	console.log(`Fetching ${entries.length} ${secretsEnv} secrets...`);

	const results = await Promise.allSettled(
		entries.map(async ([envVar, ref]) => {
			const value = await fetchSecret(ref);
			// Mask in CI logs
			console.log(`::add-mask::${value}`);
			return { envVar, value };
		}),
	);

	const secrets: Record<string, string> = {};
	const failures: string[] = [];

	for (const result of results) {
		if (result.status === "fulfilled") {
			secrets[result.value.envVar] = result.value.value;
		} else {
			failures.push(result.reason?.message ?? "Unknown error");
		}
	}

	if (failures.length > 0) {
		for (const f of failures) {
			console.error(`error: ${f}`);
		}
		throw new Error(`Failed to fetch ${failures.length} secrets`);
	}

	const outPath = join(appDir, ".secrets.json");
	writeFileSync(outPath, JSON.stringify(secrets));
	console.log(`Resolved ${entries.length} secrets`);
	return outPath;
}

// ---------------------------------------------------------------------------
// Deploy
// ---------------------------------------------------------------------------

function run(cmd: string) {
	console.log(`$ ${cmd}`);
	execSync(cmd, { cwd: appDir, stdio: "inherit" });
}

async function main() {
	const secretsPath = await resolveSecrets();

	try {
		switch (mode) {
			case "preview": {
				// Feature branch preview — branch name auto-detected from git/CI env
				run(`npx wrangler preview --json`);
				break;
			}

			case "preview-staging": {
				// Staging preview — explicitly named "staging"
				run(`npx wrangler preview --json --name staging`);
				break;
			}

			case "deploy": {
				// Production deploy
				run(`npx wrangler deploy`);
				break;
			}
		}
	} finally {
		// Clean up generated secrets file
		try {
			unlinkSync(secretsPath);
		} catch {}
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
