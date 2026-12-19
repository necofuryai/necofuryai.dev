import { execFileSync } from "node:child_process";
import { appendFileSync, lstatSync } from "node:fs";

function git(...args) {
	// A leading BOM belongs to the first filename, not to the Git output.
	return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
		.decode(execFileSync("git", args))
		.split("\0")
		.filter(Boolean);
}

export function isSource(path) {
	// The action splits Git's quoted, newline-delimited output, then reads
	// each file by name. Only pass names that survive that round trip.
	return (
		(!path.includes("/") || /^(?:scripts|src|tests)\//u.test(path)) &&
		/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path) &&
		!/^src\/(?:assets|content|data\/playlists)\//u.test(path) &&
		!/(?:^|\/)\.|\.github|["\\\p{Cc}]/u.test(path) &&
		path === path.trim()
	);
}

function requireRegularFile(path) {
	if (!lstatSync(path).isFile()) {
		throw new Error("Autofix requires regular source files");
	}
}

// The action resets the index and stages everything, including new files.
// Accept only unstaged edits of the exact files passed to the formatter.
export function verifyChanges(status, allowed) {
	for (const entry of status) {
		const path = entry.slice(3);
		if (!entry.startsWith(" M ") || !allowed.has(path)) {
			throw new Error("Unexpected working tree changes, refusing to upload");
		}
		requireRegularFile(path);
	}
}

function checkTree(allowed) {
	if (lstatSync("autofix.json", { throwIfNoEntry: false })) {
		throw new Error("autofix.json is reserved for the action");
	}
	const status = git(
		"status",
		"--porcelain=v1",
		"-z",
		"--no-renames",
		"--untracked-files=all",
	);
	verifyChanges(status, allowed);
	return status.length > 0;
}

function format(base) {
	if (!/^[a-f0-9]{40}$/u.test(base)) throw new Error("Invalid base SHA");
	checkTree(new Set());
	const files = git(
		"diff",
		"--name-only",
		"-z",
		"--no-renames",
		"--diff-filter=AM",
		`${base}...HEAD`,
		"--",
	).filter(isSource);
	if (!files.length) return false;
	for (const path of files) requireRegularFile(path);
	// pnpm exec can reinstall stale dependencies and run install scripts.
	execFileSync(
		"node_modules/.bin/biome",
		["format", "--write", ...files.map((path) => `./${path}`)],
		{ stdio: "inherit" },
	);
	return checkTree(new Set(files));
}

if (import.meta.main) {
	const { BASE_SHA, GITHUB_OUTPUT } = process.env;
	if (!GITHUB_OUTPUT) throw new Error("Missing GitHub Actions output file");
	const changed = format(BASE_SHA);
	appendFileSync(GITHUB_OUTPUT, `changed=${changed}\n`);
}
