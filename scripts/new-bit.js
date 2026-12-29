import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isBitSlug } from "../src/utils/bits/bit-slug.ts";

const args = process.argv.slice(2);
const [slug] = args;
if (args.length !== 1 || !isBitSlug(slug)) {
	console.error(`Usage: pnpm new-bit <slug>
Use lowercase letters, digits and single hyphens. "en" and "index" are reserved.`);
	process.exit(1);
}

const directory = "src/content/bits";
const file = join(directory, `${slug}.md`);
const content = `---
bitId: ${randomUUID()}
title: "${slug}"
published: ${new Date().toISOString()}
tags: []
pinned: false
draft: true
---

`;

mkdirSync(directory, { recursive: true });
try {
	writeFileSync(file, content, { flag: "wx" });
} catch (error) {
	if (error.code !== "EEXIST") throw error;
	console.error(`Error: File ${file} already exists`);
	process.exit(1);
}

console.log(`Bit ${file} created as a draft.`);
