import { visit } from "unist-util-visit";
import { hasClosingFence } from "./markdown-directives.mjs";

export const figureHint =
	":::figure[キャプション] と ::: の間に Markdown の画像を1枚置いてください。";
export const gridHint =
	":::image-grid と ::: の間には、Markdown の画像か :::figure で囲んだ画像を置いてください。";

// Use the source line for both renderers. remark-directive drops empty
// attributes and interprets the label as inline Markdown.
export function figureCaption(params) {
	return params.match(/^figure\[([^\r\n]+)\][ \t]*$/)?.[1].trim();
}

// Resolve references lazily per manuscript. A definition can follow its
// use, and Markdown takes the first definition for each identifier.
export function imageDirectiveParser(tree) {
	let references;
	function isImage(node) {
		if (node.type === "image") return Boolean(node.url.trim());
		if (node.type !== "imageReference") return false;
		if (!references) {
			references = new Map();
			visit(tree, "definition", ({ identifier, url }) => {
				if (!references.has(identifier)) references.set(identifier, url);
			});
		}
		return Boolean(references.get(node.identifier)?.trim());
	}
	return (node, raw) =>
		node.name === "figure"
			? parseFigure(node, raw, isImage)
			: parseImageGrid(node, raw, isImage);
}

function parseImageGrid(node, raw, isImage) {
	const fence = raw.match(/^(:{3,})image-grid[ \t]*\r?\n/)?.[1];
	if (node.type !== "containerDirective" || !fence) return { error: gridHint };
	if (!hasClosingFence(node, raw, fence)) {
		return {
			error: `${fence}image-grid の閉じ忘れです。末尾に ${fence} を追加してください。`,
		};
	}

	const items = [];
	for (const block of node.children) {
		if (block.type === "containerDirective" && block.name === "figure") {
			// The normal directive visitor validates and renders this caption.
			items.push(block);
			continue;
		}
		if (block.type !== "paragraph") return { error: gridHint };
		// Adjacent Markdown images can share a paragraph or occupy separate ones.
		for (const child of block.children) {
			if (
				child.type === "break" ||
				(child.type === "text" && !child.value.trim())
			)
				continue;
			if (!isImage(child)) return { error: gridHint };
			items.push(child);
		}
	}
	return items.length ? { items } : { error: gridHint };
}

function parseFigure(node, raw, isImage) {
	const opening = raw.match(/^(:{3,})([^\r\n]*)/);
	const caption = opening && figureCaption(opening[2]);
	if (node.type !== "containerDirective" || !caption)
		return { error: figureHint };
	if (!hasClosingFence(node, raw, opening[1])) {
		return {
			error: `${opening[1]}figure の閉じ忘れです。末尾に ${opening[1]} を追加してください。`,
		};
	}
	const [label, body] = node.children;
	if (
		node.children.length !== 2 ||
		!label.data?.directiveLabel ||
		body.type !== "paragraph" ||
		body.children.length !== 1 ||
		!isImage(body.children[0])
	)
		return { error: figureHint };
	return { image: body.children[0], caption };
}
