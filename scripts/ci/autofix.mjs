import { execFileSync } from "node:child_process";
import { appendFileSync, lstatSync } from "node:fs";

function git(...args) {
	// A leading BOM belongs to the first filename, not to the Git output.
	return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
		execFileSync("git", args),
	);
}

function entries(output) {
	return output.split("\0").filter(Boolean);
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
	const status = entries(
		git(
			"status",
			"--porcelain=v1",
			"-z",
			"--no-renames",
			"--untracked-files=all",
		),
	);
	verifyChanges(status, allowed);
	return status.length > 0;
}

function isBiomeUpgrade(before, after) {
	// The root manifest pins Biome to an exact release.
	const pinned = (version) =>
		typeof version === "string" && /^\d+\.\d+\.\d+$/u.test(version);
	return (
		pinned(before) &&
		pinned(after) &&
		after.localeCompare(before, "en", { numeric: true }) > 0
	);
}

export function selectSources(base, dependabot, run = git) {
	if (!/^[a-f0-9]{40}$/u.test(base)) throw new Error("Invalid base SHA");
	const mergeBase = run("merge-base", base, "HEAD").trim();
	const changes = entries(
		run(
			"diff",
			"--name-only",
			"-z",
			"--no-renames",
			...(dependabot ? [] : ["--diff-filter=AM"]),
			mergeBase,
			"HEAD",
			"--",
		),
	);
	if (!dependabot) return changes.filter(isSource);

	// Dependabot may update several packages in the same PR. Never expand
	// the scope if the PR already includes edits outside the manifests.
	if (
		!changes.includes("package.json") ||
		changes.some((path) => path !== "package.json" && path !== "pnpm-lock.yaml")
	) {
		return [];
	}
	const biomeVersion = (ref) =>
		JSON.parse(run("show", `${ref}:package.json`)).devDependencies?.[
			"@biomejs/biome"
		];
	if (!isBiomeUpgrade(biomeVersion(mergeBase), biomeVersion("HEAD"))) return [];
	return entries(run("ls-files", "-z")).filter(isSource);
}

function format(files) {
	if (!files.length) return false;
	checkTree(new Set());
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
	const { BASE_SHA, DEPENDABOT, GITHUB_OUTPUT } = process.env;
	if (!GITHUB_OUTPUT) throw new Error("Missing GitHub Actions output file");
	const files = selectSources(BASE_SHA, DEPENDABOT === "true");
	if (process.argv[2] === "--check") {
		appendFileSync(GITHUB_OUTPUT, `has_sources=${files.length > 0}\n`);
	} else {
		appendFileSync(GITHUB_OUTPUT, `changed=${format(files)}\n`);
	}
}
