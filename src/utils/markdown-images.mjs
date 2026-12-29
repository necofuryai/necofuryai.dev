import { hasClosingFence } from "./markdown-directives.mjs";

export const figureHint =
	":::figure[キャプション] と ::: の間に Markdown の画像を1枚置いてください。";

// Use the source line for both renderers. remark-directive drops empty
// attributes and interprets the label as inline Markdown.
export function figureCaption(params) {
	return params.match(/^figure\[([^\r\n]+)\][ \t]*$/)?.[1].trim();
}

function isImage(node) {
	return (
		(node.type === "image" && Boolean(node.url)) ||
		node.type === "imageReference"
	);
}

export function parseFigure(node, raw) {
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
