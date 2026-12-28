import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { devNull } from "node:os";
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertWarningsVisible } from "./ci/warning-policy.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = fileURLToPath(import.meta.resolve("wrangler"));

// Wrangler loads .env before dispatching a command, independently of its
// dev-vars loader. Use an empty input and isolate its home from real accounts.
function run(args, home) {
	mkdirSync(home, { recursive: true });
	const env = {
		PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
		HOME: home,
		XDG_CONFIG_HOME: home,
		XDG_CACHE_HOME: home,
		CI: "1",
		CLOUDFLARE_AUTH_USE_KEYRING: "false",
		CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
		WRANGLER_SEND_METRICS: "false",
		WRANGLER_SEND_ERROR_REPORTS: "false",
		WRANGLER_HIDE_BANNER: "true",
		WRANGLER_NO_SKILLS_UPDATE_PROMPTS: "true",
		WRANGLER_WRITE_LOGS: "false",
	};
	// fork replaces both the parent's arguments and environment.
	const argv = [...args, "--env", "local", `--env-file=${devNull}`];
	assertWarningsVisible(["wrangler", ...argv], env);
	return fork(cli, argv, { cwd: root, execArgv: [], env });
}

async function finish(child) {
	const [code, signal] = await once(child, "exit");
	if (code !== 0) throw new Error(`Wrangler exited with ${signal ?? code}`);
}

export function migrate(home) {
	return finish(
		run(
			[
				"d1",
				"migrations",
				"apply",
				"REACTIONS_DB",
				"--local",
				"--force",
				"--persist-to",
				resolve(home, "state"),
			],
			home,
		),
	);
}

export function serve(home, assets) {
	return run(
		[
			"dev",
			"--local",
			"--ip",
			"127.0.0.1",
			"--no-infer-origin-from-routes",
			"--persist-to",
			resolve(home, "state"),
			// Browser sessions need HTTPS for the __Host- cookie in WebKit.
			// Integration tests manage Cookie headers on their own loopback port.
			...(assets
				? [
						"--assets",
						assets,
						"--port",
						"0",
						"--inspector-port",
						"0",
						"--log-level",
						"warn",
					]
				: ["--local-protocol", "https"]),
		],
		home,
	);
}

if (import.meta.main) {
	const home = resolve(root, ".wrangler/local");
	switch (process.argv[2]) {
		case "types":
			await finish(
				run(
					[
						"types",
						".wrangler/worker-configuration.d.ts",
						"--no-include-main-module",
					],
					home,
				),
			);
			break;
		case "dev":
			await migrate(home);
			await finish(serve(home));
			break;
		default:
			throw new Error("Expected types or dev");
	}
}
