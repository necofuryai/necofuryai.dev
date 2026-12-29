import { h } from "hastscript";
import { visit } from "unist-util-visit";
import { mermaidLabels, renderMermaid } from "../utils/diagrams/mermaid.mjs";
import { contentLocale } from "./remark-directive-rehype.js";

function diagramBlock(node, images, locale) {
	const english = locale === "en";
	const summary = english ? "Mermaid source" : "Mermaid のソース";
	const { title, description } = mermaidLabels(node.value);
	const alt =
		description || title || (english ? "Mermaid diagram" : "Mermaid の図");
	const figure = [
		h("img.mermaid-light", { ...images.light, alt }),
		h("img.mermaid-dark", { ...images.dark, alt, dataPagefindIgnore: "" }),
	];
	if (title) figure.push(h("figcaption", title));
	return {
		type: "mermaidDiagram",
		data: { hName: "div", hProperties: { className: ["mermaid-diagram"] } },
		children: [
			{
				type: "mermaidFigure",
				data: {
					hName: "figure",
					hProperties: { className: ["article-figure"] },
					hChildren: figure,
				},
			},
			{
				type: "mermaidSource",
				data: { hName: "details", hProperties: { dataPagefindIgnore: "" } },
				children: [
					{
						type: "mermaidSummary",
						data: { hName: "summary" },
						children: [{ type: "text", value: summary }],
					},
					// Keep Expressive Code highlighting and the existing copy button.
					node,
				],
			},
		],
	};
}

export function remarkMermaid() {
	return async (tree, file) => {
		const diagrams = [];
		visit(tree, "code", (node, index, parent) => {
			if (
				node.lang === "mermaid" &&
				parent.type !== "codePanel" &&
				parent.name !== "code-group"
			)
				diagrams.push({ node, index, parent });
		});
		for (const { node, index, parent } of diagrams) {
			const images = await renderMermaid(node.value);
			// Astro also renders unfinished drafts. Keep the code visible on
			// failure and report the exact manuscript location in check:markdown.
			if (!images.error)
				parent.children[index] = diagramBlock(
					node,
					images,
					contentLocale(file),
				);
		}
	};
}
