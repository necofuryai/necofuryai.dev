import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function ensurePlaywrightBrowsers(env, run = execFileSync) {
	// CI uses the browsers in the pinned Playwright image.
	if (env.CI || env.WORKERS_CI === "1") return;
	if (["1", "true"].includes(env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD)) return;

	// Let the project's CLI select the revisions and keep other projects' browsers.
	const cli = fileURLToPath(import.meta.resolve("@playwright/test/cli"));
	run(process.execPath, [cli, "install", "--no-remove", "chromium", "webkit"], {
		stdio: "inherit",
	});
}

if (import.meta.main) ensurePlaywrightBrowsers(process.env);
