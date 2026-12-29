export type BitFilters = {
	tags: string[];
	match: "any" | "all";
	sort: "newest" | "oldest" | "popular";
	tagSort: "name" | "count";
	page: number;
};

function uniqueTags(tags: readonly string[]) {
	return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

export function parseBitFilters(search: string): BitFilters {
	const params = new URLSearchParams(search);
	const rawPage = params.get("page") ?? "";
	const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
	const sort = params.get("sort");
	return {
		tags: uniqueTags(params.getAll("tag")),
		match: params.get("match") === "all" ? "all" : "any",
		sort: sort === "oldest" || sort === "popular" ? sort : "newest",
		tagSort: params.get("tagSort") === "count" ? "count" : "name",
		page: Number.isSafeInteger(page) && page > 0 ? page : 1,
	};
}

export function bitSearch(filters: BitFilters): string {
	const params = new URLSearchParams();
	for (const tag of uniqueTags(filters.tags)) params.append("tag", tag);
	if (filters.match === "all") params.set("match", "all");
	if (filters.sort !== "newest") params.set("sort", filters.sort);
	if (filters.tagSort === "count") params.set("tagSort", "count");
	if (Number.isSafeInteger(filters.page) && filters.page > 1) {
		params.set("page", String(filters.page));
	}
	return params.size ? `?${params}` : "";
}

// Use the same collation on the build server and in the browser.
const tagNames = new Intl.Collator("ja");

export function bitTags(
	items: readonly { tags: readonly string[] }[],
	sort: BitFilters["tagSort"],
): { name: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const item of items) {
		for (const tag of new Set(item.tags)) {
			counts.set(tag, (counts.get(tag) ?? 0) + 1);
		}
	}
	return Array.from(counts, ([name, count]) => ({ name, count })).sort(
		(a, b) => {
			if (sort === "count" && a.count !== b.count) return b.count - a.count;
			const order = tagNames.compare(a.name, b.name);
			if (order || a.name === b.name) return order;
			// Distinct Unicode spellings can have the same collation key.
			return a.name < b.name ? -1 : 1;
		},
	);
}

type BitOrder = {
	published: Date | number;
	pinned?: boolean;
	dateOrder?: number;
};

// Use the same comparison for Astro's initial list and Svelte's filtered
// pages. Popular order comes from the Worker, without any pin adjustment.
export function compareBitOrder(
	a: BitOrder,
	b: BitOrder,
	sort: BitFilters["sort"],
) {
	if (sort === "newest" && !!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
	const difference = b.published.valueOf() - a.published.valueOf();
	if (difference) return sort === "oldest" ? -difference : difference;
	// Astro's initial HTML already puts pins first. Restore the original tie
	// order when the reader switches to oldest first.
	return (a.dateOrder ?? 0) - (b.dateOrder ?? 0);
}

export function filterBits<T extends BitOrder & { tags: readonly string[] }>(
	items: readonly T[],
	filters: BitFilters,
): T[] {
	const { tags, match, sort } = filters;
	const matches = items.filter((item) => {
		if (!tags.length) return true;
		return match === "all"
			? tags.every((tag) => item.tags.includes(tag))
			: tags.some((tag) => item.tags.includes(tag));
	});
	// The Worker ranks the entire filtered set for popular. Until that page
	// arrives, keep a readable date-ordered fallback.
	return matches.sort((a, b) => compareBitOrder(a, b, sort));
}
