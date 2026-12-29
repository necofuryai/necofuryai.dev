// The first bracketed label belongs to the tab. Leave all following
// options (titles, line highlights, folding, etc.) to Expressive Code.
export function parseCodeTab(meta) {
	const prefix = meta?.match(/^\[([^[\]]+)\](?:\s+|$)/);
	const label = prefix?.[1].trim().replace(/\s+/g, " ");
	if (!label) return;
	return { label, meta: meta.slice(prefix[0].length) || null };
}

export function parseCodeGroup(node, raw) {
	if (
		node.type !== "containerDirective" ||
		!/^:{3,}code-group[ \t]*\r?\n/.test(raw) ||
		node.children.length < 2
	)
		return;

	const labels = new Set();
	const tabs = [];
	for (const block of node.children) {
		if (block.type !== "code" || !block.lang || !block.value.trim()) return;
		const tab = parseCodeTab(block.meta);
		if (!tab || labels.has(tab.label)) return;
		labels.add(tab.label);
		tabs.push({ label: tab.label, code: { ...block, meta: tab.meta } });
	}
	return tabs;
}
