import { posix } from "node:path";

export const extensions = [
	".ts",
	".tsx",
	".js",
	".jsx",
	".mts",
	".mjs",
	".cts",
	".cjs",
];

// Only project source files are eligible for import resolution and load checks.
// In particular, do not open ignored credentials, declarations or assets.
export function moduleFile(path) {
	return (
		extensions.includes(posix.extname(path)) &&
		!path.startsWith("/") &&
		!/[\\:\0]/.test(path) &&
		!/(?:^|\/)(?:node_modules|dist|public|assets|docs|tests?|fixtures|playwright-report|test-results|src\/content)(?:\/|$)/.test(
			path,
		) &&
		!/(?:^|\/)\.(?!github\/)/.test(path) &&
		!/\.(?:d|test|spec)\.[cm]?[jt]sx?$/.test(path)
	);
}
