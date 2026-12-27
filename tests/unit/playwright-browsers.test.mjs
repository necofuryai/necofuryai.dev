import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ensurePlaywrightBrowsers } from "../../scripts/ensure-playwright-browsers.mjs";

test("local UI tests use the project's Playwright CLI and preserve other browsers", () => {
	const calls = [];
	ensurePlaywrightBrowsers({}, (bin, args) => calls.push([bin, args]));
	assert.deepEqual(calls, [
		[
			process.execPath,
			[
				fileURLToPath(import.meta.resolve("@playwright/test/cli")),
				"install",
				"--no-remove",
				"chromium",
				"webkit",
			],
		],
	]);
});

test("CI and explicit opt-outs leave browser provisioning to the environment", () => {
	for (const env of [
		{ CI: "true" },
		{ WORKERS_CI: "1" },
		{ PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
		{ PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "true" },
	]) {
		ensurePlaywrightBrowsers(env, () => assert.fail("unexpected install"));
	}
});

test("a failed browser install stops the UI test command", () => {
	const failure = new Error("download failed");
	assert.throws(
		() =>
			ensurePlaywrightBrowsers({}, () => {
				throw failure;
			}),
		failure,
	);
});
