import assert from "node:assert/strict";
import { test } from "node:test";
import {
	githubRelease,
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

test("related links stay in the contribution repository and match their labels", () => {
	for (const item of openSourceContributions) {
		assert.match(item.url, githubItem);
		const repo = new URL("../", item.url).href;
		for (const link of item.related ?? []) {
			assert.ok(link.url.startsWith(repo), link.url);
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

test("release labels come from the tag, preserving the original URL", () => {
	for (const [tag, version] of [
		["v2026.9.13", "v2026.9.13"],
		["1.2.3/?ref=4.5.6#notes", "v1.2.3"],
		["@scope%2Fpackage@2.3.4", "v2.3.4"],
		["%40scope%2Fpackage%401.2.3-rc.1", "v1.2.3-rc.1"],
	]) {
		const url = `https://github.com/example/project/releases/tag/${tag}`;
		assert.deepEqual(githubRelease(url), { state: "released", url, version });
	}
});

test("a release needs a manual version when the URL has no versioned tag", () => {
	for (const url of [
		"https://github.com/example/project/pull/254?ref=v9.9.9",
		"https://github.com/example/project/releases/tag/stable",
	]) {
		assert.throws(() => githubRelease(url), /version/);
		assert.deepEqual(githubRelease(url, "v1.0.3"), {
			state: "released",
			url,
			version: "v1.0.3",
		});
	}
});

test("a recognizable release tag takes precedence over a manual fallback", () => {
	const url = "https://github.com/example/project/releases/tag/v1.2.3";
	assert.equal(githubRelease(url, "v1.0.0").version, "v1.2.3");
});

test("release links reject non-GitHub URLs and invalid manual versions", () => {
	assert.throws(
		() => githubRelease("https://example.com/owner/repo/pull/42", "v1.0.3"),
		/GitHub URL/,
	);
	assert.throws(
		() => githubRelease("https://github.com/owner/repo/pull/42", "unknown"),
		/version/,
	);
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
		const repo = new URL("../", url).href;
		assert.ok(status.url.startsWith(repo), status.url);
		const path = status.url.slice(repo.length).split(/[?#]/, 1)[0];
		if (/^pull\/[1-9]\d*\/?$/.test(path)) continue;
		assert.match(path, /^releases\/tag\/.+/);
		const version = decodeURIComponent(path).match(
			/[/@]v?(\d[\w.+-]*)\/?$/,
		)?.[1];
		if (version) assert.equal(status.version, `v${version}`);
	}
});
