import assert from "node:assert/strict";
import { test } from "node:test";
import {
	openSourceContributions,
	relatedGitHubLink,
} from "../../src/data/open-source.ts";

const githubItem =
	/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues|discussions)\/[1-9]\d*$/;

test("related links derive the reference from the GitHub path and keep the full URL", () => {
	const issue =
		"https://github.com/example/project/issues/42?ref=123#issuecomment-456";
	assert.deepEqual(relatedGitHubLink(issue), {
		url: issue,
		label: { ja: "Issue #42", en: "Issue #42" },
	});

	const pr = "https://github.com/example/project/pull/73/";
	const prefix = { ja: "元の", en: "Original" };
	assert.deepEqual(relatedGitHubLink(pr, prefix), {
		url: pr,
		label: { ja: "元の PR #73", en: "Original PR #73" },
	});
});

test("related links reject invalid GitHub issue and PR targets", () => {
	for (const url of [
		"https://example.com/owner/repo/issues/42",
		"https://github.com/owner/repo/issues/0",
		"https://github.com/owner/repo/pull/new",
		"https://github.com/owner/repo/releases/tag/42",
	]) {
		assert.throws(() => relatedGitHubLink(url), /GitHub issue or pull request/);
	}
});

test("contributions link to numbered GitHub items and related labels match their targets", () => {
	for (const item of openSourceContributions) {
		assert.match(item.url, githubItem);
		for (const link of item.related ?? []) {
			const { origin, pathname } = new URL(link.url);
			const path = pathname.replace(/\/$/, "");
			assert.match(origin + path, githubItem);
			for (const locale of ["ja", "en"]) {
				const label = link.label[locale];
				assert.ok(label.endsWith(`#${path.split("/").at(-1)}`), label);
			}
		}
	}
});

test("a release links to its tag or version bump PR in the same repository", () => {
	for (const { url, status } of openSourceContributions) {
		// Cloudflare lists the changes in the plugin version bump PR without tagging a release.
		if (url === "https://github.com/cloudflare/skills/pull/220") {
			assert.equal(status.state, "released");
			assert.equal(status.version, "v1.0.3");
			assert.equal(status.url, "https://github.com/cloudflare/skills/pull/254");
			continue;
		}
		if (status.state !== "released") continue;
		assert.match(status.version, /^v\d/);
		// Biome tags use the scoped package name and omit the display prefix "v".
		const tag = url.startsWith("https://github.com/biomejs/biome/")
			? `@biomejs%2Fbiome@${status.version.slice(1)}`
			: status.version;
		assert.equal(status.url, new URL(`../releases/tag/${tag}`, url).href);
	}
});
