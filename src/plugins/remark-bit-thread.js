// Only a standalone, top-level HTML node can split a Bit. Code examples,
// math and quoted text must not accidentally start a new part.
export function splitBitThread(tree) {
	const parts = [[]];
	const markers = [];
	for (const node of tree.children) {
		if (node.type === "html" && node.value.trim() === "<!-- thread -->") {
			markers.push(node);
			parts.push([]);
		} else {
			parts.at(-1).push(node);
		}
	}
	const empty = parts.findIndex(
		(part) =>
			!part.some(
				(node) =>
					node.type !== "definition" && node.type !== "footnoteDefinition",
			),
	);
	const issue =
		empty < 0
			? undefined
			: {
					line: (markers[empty] ?? markers.at(-1))?.position?.start.line ?? 1,
					message: `スレッドの ${empty + 1} 件目に本文がありません。`,
				};
	return { parts, markers, issue };
}

export function remarkBitThread() {
	return (tree, file) => {
		if (!/[/\\]src[/\\]content[/\\]bits[/\\]/.test(file.path)) return;
		const { parts, markers, issue } = splitBitThread(tree);
		const { frontmatter } = file.data.astro;
		if (issue && frontmatter.draft !== true) {
			file.fail(issue.message, { line: issue.line, column: 1 });
		}

		// Group before remark-sectionize so a heading cannot absorb the next part.
		frontmatter.threadCount = parts.length;
		// Let RSS reuse the parsed boundaries, including exclusions for code and math.
		frontmatter.threadMarkerLines = markers.map(
			(node) => node.position.start.line,
		);
		tree.children = parts.map((children, index) => ({
			type: "bitPart",
			data: { hName: "div", hProperties: { dataBitPart: index + 1 } },
			children,
		}));
	};
}
