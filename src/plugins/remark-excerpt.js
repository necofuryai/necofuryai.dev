import { toString as mdastToString } from "mdast-util-to-string";

/* Use the post's first paragraph as the excerpt */
export function remarkExcerpt() {
	return (tree, { data }) => {
		let excerpt = "";
		const first = tree.children[0];
		const content = first?.type === "bitPart" ? first.children : tree.children;
		for (const node of content) {
			if (node.type !== "paragraph") {
				continue;
			}
			excerpt = mdastToString(node);
			break;
		}
		data.astro.frontmatter.excerpt = excerpt;
	};
}
