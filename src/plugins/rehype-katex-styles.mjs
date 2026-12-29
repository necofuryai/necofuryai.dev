import { h } from "hastscript";
import { SKIP, visit } from "unist-util-visit";
import { contentLocale } from "./remark-directive-rehype.js";

// Run after rehype-katex so literal dollar signs and code samples don't
// request the stylesheet. A single inline formula also needs the fonts.
export function rehypeKatexStyles() {
	return (tree, file) => {
		let hasKatex = false;
		visit(tree, { type: "element", tagName: "span" }, (node, index, parent) => {
			const classes = node.properties.className;
			if (classes?.includes("katex-display")) {
				// Keep long equations scrollable before scripts run, or without JS.
				const viewport = h(
					"div.katex-viewport",
					{
						role: "group",
						ariaLabel: contentLocale(file) === "en" ? "Equation" : "数式",
						tabIndex: 0,
					},
					node,
				);
				parent.children[index] = h("div.katex-display-container", viewport);
			} else if (!classes?.includes("katex")) return;
			hasKatex = true;
			return SKIP;
		});
		file.data.astro.frontmatter.hasKatex = hasKatex;
	};
}
