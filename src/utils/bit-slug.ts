export function isBitSlug(value: string): boolean {
	return (
		value !== "en" &&
		value !== "index" &&
		/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
	);
}

// Keep the file path as Astro's entry ID. The language-independent bitId
// belongs to the manuscript and stays the same if the file is renamed.
export function bitEntryId(path: string) {
	const file = path.replaceAll("\\", "/");
	const id = file.replace(/\.md$/, "");
	if (!file.endsWith(".md") || !isBitSlug(id.replace(/^en\//, ""))) {
		throw new Error(`Expected <slug>.md or en/<slug>.md in bits, got ${path}`);
	}
	return id;
}
