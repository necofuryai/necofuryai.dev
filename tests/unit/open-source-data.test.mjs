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

test("a release links to its tag in the same repository", () => {
	for (const { url, status } of openSourceContributions) {
		if (status.state !== "released") continue;
		assert.equal(
			status.url,
			new URL(`../releases/tag/${status.version}`, url).href,
		);
	}
});
