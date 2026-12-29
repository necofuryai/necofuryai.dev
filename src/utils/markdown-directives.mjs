// The Markdown renderer and manuscript checks use the same list grammar.
// RSS only needs the names because it keeps the native Markdown lists.
export const listDirectives = new Map([
	[
		"steps",
		{
			ordered: true,
			ja: "手順",
			en: "Steps",
			hint: ":::steps と ::: の間には、空の項目がない番号付きリストを1つ書いてください。",
		},
	],
	[
		"timeline",
		{
			ordered: false,
			ja: "タイムライン",
			en: "Timeline",
			hint: ":::timeline と ::: の間には、空の項目がない箇条書きのリストを1つ書いてください。",
		},
	],
]);

// A container can end at EOF or at the end of its enclosing list or quote.
// Its last child's closing fence cannot also close the parent.
export function hasClosingFence(node, raw, fence) {
	const last = node.children?.at(-1);
	// Generated nodes such as remark-sectionize's sections have no position.
	if (last?.position && last.position.end.line >= node.position.end.line)
		return false;
	// A deeply indented fence or a literal "> ```" may itself be code.
	if (node.value) {
		const lines = node.position.end.line - node.position.start.line;
		if (lines <= node.value.split("\n").length) return false;
	}
	const closing = raw.match(/\n[ \t>]*(:+|`+|~+|\$+)[ \t]*$/);
	return closing?.[1].startsWith(fence);
}

function hasVisibleContent(child) {
	if (child.type === "definition" || child.type === "footnoteDefinition")
		return false;
	if (child.type === "html")
		return child.value.replace(/<!--[\s\S]*?-->/g, "").trim().length > 0;
	return true;
}

export function parseListDirective(node, raw) {
	const kind = listDirectives.get(node.name);
	const opening = raw.match(/^(:{3,})([\w-]+)[ \t]*\r?\n/);
	if (node.type !== "containerDirective" || opening?.[2] !== node.name)
		return { error: kind.hint };
	const fence = opening[1];
	if (!hasClosingFence(node, raw, fence)) {
		return {
			error: `${fence}${node.name} の閉じ忘れです。末尾に ${fence} を追加してください。`,
		};
	}

	const [list] = node.children;
	if (
		node.children.length !== 1 ||
		list.type !== "list" ||
		list.ordered !== kind.ordered ||
		!list.children.length ||
		list.children.some((item) => !item.children.some(hasVisibleContent))
	)
		return { error: kind.hint };

	return { list };
}
