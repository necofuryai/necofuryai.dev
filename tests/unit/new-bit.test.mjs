import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "@astrojs/markdown-remark";

const script = fileURLToPath(
	new URL("../../scripts/new-bit.js", import.meta.url),
);

function fixture(t) {
	const cwd = mkdtempSync(join(tmpdir(), "new-bit-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	return {
		cwd,
		file: (slug) => join(cwd, "src/content/bits", `${slug}.md`),
		run: (...args) =>
			spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" }),
	};
}

test("new-bit creates Japanese drafts with unique IDs and UTC timestamps", (t) => {
	const { run, file } = fixture(t);
	const ids = new Set();
	for (const slug of ["hello-world-42", "123"]) {
		const start = Date.now();
		const result = run(slug);
		assert.equal(result.status, 0, result.stderr);
		const source = readFileSync(file(slug), "utf8");
		const { frontmatter, content } = parseFrontmatter(source);
		const { bitId, title, published, tags, draft } = frontmatter;
		assert.match(
			bitId,
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		ids.add(bitId);
		assert.equal(title, slug);
		assert.ok(published instanceof Date);
		assert.ok(
			published.getTime() >= start && published.getTime() <= Date.now(),
		);
		assert.ok(source.includes(`published: ${published.toISOString()}\n`));
		assert.deepEqual(tags, []);
		assert.equal(frontmatter.pinned, false);
		assert.equal(draft, true);
		assert.equal(content.trim(), "");
	}
	assert.equal(ids.size, 2);
});

test("new-bit preserves an existing manuscript", (t) => {
	const { run, file } = fixture(t);
	const first = run("keep");
	assert.equal(first.status, 0, first.stderr);
	writeFileSync(file("keep"), "Existing text");
	const second = run("keep");
	assert.equal(second.status, 1);
	assert.match(second.stderr, /already exists/);
	assert.equal(readFileSync(file("keep"), "utf8"), "Existing text");
});

test("new-bit rejects invalid arguments before creating any files", (t) => {
	const { cwd, run } = fixture(t);
	for (const args of [
		[],
		[""],
		["one", "two"],
		["en"],
		["index"],
		["../outside"],
		["en/nested"],
		["extension.md"],
		["Upper"],
		["日本語"],
		["two--hyphens"],
		["trailing-"],
		["-leading"],
		["under_score"],
	]) {
		const result = run(...args);
		assert.equal(result.status, 1, JSON.stringify(args));
		assert.match(result.stderr, /Usage: pnpm new-bit <slug>/);
	}
	assert.deepEqual(readdirSync(cwd), []);
});
