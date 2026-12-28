import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { extractRunScript } from "./fixtures/workflow-step.mjs";

const workflow = readFileSync(
	new URL("../../.github/workflows/biome.yml", import.meta.url),
	"utf8",
);
const step = extractRunScript(workflow, "Lint all GitHub Actions workflows");

test("quality runs actionlint on every workflow for each PR to main", () => {
	assert.match(workflow, /^on:\s+pull_request:\s+branches: \[main\]/m);
	assert.doesNotMatch(workflow, /^\s*paths(?:-ignore)?:/m);
	// With no file arguments, actionlint discovers both .yml and .yaml files.
	assert.match(
		step.trimEnd(),
		/\nnode scripts\/ci\/run-checked-tool\.mjs actionlint -color$/,
	);
});

test("quality fails before downloading actionlint if ShellCheck is missing", () => {
	assert.match(step, /\bcommand -v shellcheck\b/);
	const result = spawnSync("/bin/bash", ["-c", step], {
		env: { PATH: "/nonexistent" },
		encoding: "utf8",
	});
	assert.equal(result.status, 1);
	assert.match(result.stderr, /::error::ShellCheck is required/);
});

test("actionlint is pinned and its archive is verified before extraction", () => {
	assert.match(workflow, /ACTIONLINT_VERSION: "\d+\.\d+\.\d+"/);
	assert.match(workflow, /ACTIONLINT_SHA256: [0-9a-f]{64}$/m);
	const verify = step.indexOf("sha256sum --check -");
	assert.ok(verify >= 0 && verify < step.indexOf("tar -xzf"));
});
