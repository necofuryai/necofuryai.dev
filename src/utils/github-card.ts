// Shared by the Markdown checker, the remark plugin, RSS and the API client.
// Keep both the request path and the cache key to exactly two safe segments.
export function isGitHubRepo(value: unknown): value is string {
	return (
		typeof value === "string" &&
		/^[a-z0-9][a-z0-9_-]*\/(?!\.{1,2}$)[a-z0-9_.-]+$/i.test(value)
	);
}

export function parseGitHubDirective(line: string) {
	const repo = line
		.trim()
		.match(/^::github\{[ \t]*repo=(["']?)([^"'\s{}]+)\1[ \t]*\}$/)?.[2];
	return isGitHubRepo(repo) ? repo : undefined;
}

// Only markers recorded by remark are eligible. A tag in raw HTML or a
// code example must not introduce another repository into the request set.
export function splitGitHubCards(html: string, repos: readonly string[]) {
	const parts: (string | { repo: string })[] = [];
	let start = 0;
	const marker = /<github-card data-card="(\d+)">([^<]+)<\/github-card>/g;
	for (const match of html.matchAll(marker)) {
		const repo = repos[Number(match[1])];
		if (repo !== match[2] || !isGitHubRepo(repo)) continue;
		parts.push(html.slice(start, match.index), { repo });
		start = match.index + match[0].length;
	}
	parts.push(html.slice(start));
	return parts;
}
