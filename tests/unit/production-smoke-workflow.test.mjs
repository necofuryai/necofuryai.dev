import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { extractRunScript } from "./fixtures/workflow-step.mjs";

const workflow = readFileSync(
	new URL("../../.github/workflows/production-smoke.yml", import.meta.url),
	"utf8",
);
const skip = process.platform === "win32";

// Exercise the actual shell steps without a GitHub token or network access.
function execute(step, stubs, env) {
	return spawnSync(
		"bash",
		[
			"--noprofile",
			"--norc",
			"-c",
			`${stubs}\n${extractRunScript(workflow, step)}`,
		],
		{
			encoding: "utf8",
			env: { PATH: process.env.PATH, ...env },
		},
	);
}

test("only the latest successful Workers Build on the current main can trigger probes", {
	skip,
}, (t) => {
	const dir = mkdtempSync(join(tmpdir(), "smoke-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const output = join(dir, "output");
	const success = {
		id: 42,
		head_sha: "abc",
		status: "completed",
		conclusion: "success",
		check_suite: { id: 7 },
	};
	function check(runs, overrides = {}) {
		writeFileSync(output, "");
		const result = execute(
			"Confirm the current production build",
			`
			gh() {
				case "$*" in
					*commits/abc/check-runs*app_id=85455*"check_name=Workers Builds: necofuryai-dev"*) echo "$RUNS" ;;
					*check-suites/7*) echo "$BRANCH" ;;
					*git/ref/heads/main*) echo "$HEAD" ;;
					*) exit 99 ;;
				esac
			}
		`,
			{
				GITHUB_REPOSITORY: "owner/repo",
				GITHUB_SHA: "abc",
				GITHUB_OUTPUT: output,
				EVENT_CHECK_ID: "42",
				HEAD: "abc",
				BRANCH: "main",
				RUNS: JSON.stringify({ check_runs: runs }),
				...overrides,
			},
		);
		return [result.status, readFileSync(output, "utf8")];
	}
	const ready = [0, "ready=true\n"];
	const older = { ...success, id: 41, status: "in_progress", conclusion: null };
	assert.deepEqual(check([success, older]), ready);
	assert.deepEqual(check([success], { EVENT_CHECK_ID: "" }), ready);
	assert.deepEqual(check([success], { BRANCH: "preview" }), [0, ""]);
	assert.deepEqual(check([success], { HEAD: "def" }), [0, ""]);
	assert.deepEqual(check([success], { EVENT_CHECK_ID: "41" }), [0, ""]);
	assert.deepEqual(check([]), [1, ""]);
	assert.deepEqual(check([{ ...success, head_sha: "def" }]), [1, ""]);
	assert.deepEqual(check([{ ...success, conclusion: "failure" }]), [1, ""]);
	assert.deepEqual(
		check([success, { ...older, id: 43 }], { EVENT_CHECK_ID: "" }),
		[1, ""],
	);
});

test("production probes reject redirects, HTTP errors and HTML in place of XML or JSON", {
	skip,
}, () => {
	function probe(feed, ranking = "200 application/json") {
		return execute(
			"Check public routes",
			`
			sleep() { :; }
			curl() {
				[[ "$*" == *--head* && "$*" != *--location* ]] || exit 99
				case "\${!#}" in
					https://necofuryai.dev/en/rss.xml) echo "$FEED" ;;
					https://necofuryai.dev/api/bits/ranking) echo "$RANKING" ;;
					https://necofuryai.dev/*.xml) echo '200 application/xml' ;;
					https://necofuryai.dev/robots.txt) echo '200 text/plain' ;;
					https://necofuryai.dev/pagefind/pagefind.js) echo '200 text/javascript' ;;
					https://necofuryai.dev/*/) echo '200 text/html; charset=utf-8' ;;
					https://necofuryai.dev/) echo '200 text/html' ;;
					*) exit 99 ;;
				esac
			}
		`,
			{ FEED: feed, RANKING: ranking },
		);
	}
	const ok = probe("200 application/xml; charset=utf-8");
	assert.equal(ok.status, 0, ok.stderr);
	assert.match(ok.stdout, /Checking \/bits\//);
	assert.match(ok.stdout, /Checking \/en\/bits\//);
	assert.match(ok.stdout, /Checking \/api\/bits\/ranking/);
	for (const ranking of ["200 text/html", "503 application/json"]) {
		const result = probe("200 application/xml", ranking);
		assert.equal(result.status, 1);
		assert.match(result.stdout, /::error::.*\/api\/bits\/ranking/);
	}
	for (const feed of [
		"301 application/xml",
		"503 text/plain",
		"200 text/html",
	]) {
		const result = probe(feed);
		assert.equal(result.status, 1);
		assert.match(result.stdout, /::error::.*\/en\/rss\.xml/);
	}
});
