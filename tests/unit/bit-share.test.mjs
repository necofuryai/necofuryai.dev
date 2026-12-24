import assert from "node:assert/strict";
import { test } from "node:test";
import { bitShareLinks } from "../../src/utils/bit-share.ts";

test("share links preserve the title and canonical URL without adding parameters", () => {
	const title = "C++ & Go #1? 100% = 日本語 / 🐈";
	const url = "https://necofuryai.dev/en/bits/a-1/";
	const links = bitShareLinks(title, url);
	for (const [key, endpoint, parameters] of [
		["x", "https://x.com/intent/tweet", { text: title, url }],
		[
			"bluesky",
			"https://bsky.app/intent/compose",
			{ text: `${title}\n${url}` },
		],
		[
			"line",
			"https://social-plugins.line.me/lineit/share",
			{ url, text: title },
		],
		["hatena", "https://b.hatena.ne.jp/entry/panel/", { url, btitle: title }],
	]) {
		const target = new URL(links[key]);
		assert.equal(target.origin + target.pathname, endpoint);
		assert.equal(target.hash, "");
		assert.deepEqual(Object.fromEntries(target.searchParams), parameters);
	}
});
