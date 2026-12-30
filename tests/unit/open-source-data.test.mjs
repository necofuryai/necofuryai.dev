import assert from "node:assert/strict";
import { test } from "node:test";
import { openSourceContributions } from "../../src/data/open-source.ts";

const githubItem =
	/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues|discussions)\/[1-9]\d*$/;

test("contributions link to numbered GitHub items and related labels match their targets", () => {
	for (const item of openSourceContributions) {
		assert.match(item.url, githubItem);
		for (const link of item.related ?? []) {
			assert.match(link.url, githubItem);
			for (const locale of ["ja", "en"]) {
				const label = link.label[locale];
				assert.ok(label.endsWith(`#${link.url.split("/").at(-1)}`), label);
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
