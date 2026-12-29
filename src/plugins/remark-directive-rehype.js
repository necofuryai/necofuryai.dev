import { h } from "hastscript";
import { SKIP, visit } from "unist-util-visit";
import { parseCodeGroup } from "../utils/code-group.mjs";
import {
	getDiagram,
	parseDiagramDirective,
} from "../utils/diagrams/registry.ts";

function directiveSource(node, file) {
	const { start, end } = node.position;
	return file.value.slice(start.offset, end.offset);
}

function diagramNode(node, file) {
	const raw = directiveSource(node, file);
	const id = node.type === "leafDirective" && parseDiagramDirective(raw);
	const lang = file.data.astro.frontmatter.lang;
	const english = lang
		? /^en(?:$|[-_])/i.test(lang)
		: /[/\\](posts|spec|bits)[/\\]en[/\\]/.test(file.path);
	const diagram = getDiagram(id, english ? "en" : "ja");
	// Keep typos visible in drafts. The published-source check reports them.
	if (!diagram)
		return { hName: "code", hChildren: [{ type: "text", value: raw }] };
	return {
		hName: "article-diagram",
		hProperties: { className: ["not-prose"], dataDiagram: id },
		hChildren: [h("strong", diagram.title), h("p", diagram.summary)],
	};
}

export function parseDirectiveNode() {
	return (tree, file) => {
		visit(tree, (node) => {
			if (
				node.type === "containerDirective" ||
				node.type === "leafDirective" ||
				node.type === "textDirective"
			) {
				if (node.name === "diagram") {
					node.data = diagramNode(node, file);
					return SKIP;
				}
				if (node.name === "code-group") {
					const tabs = parseCodeGroup(node, directiveSource(node, file));
					if (!tabs) {
						node.data = {
							hName: node.type === "textDirective" ? "span" : "div",
						};
						return;
					}
					// Keep regular mdast code nodes for highlighting and expose
					// every labeled example even before the custom element loads.
					node.data = { hName: "code-tabs" };
					node.children = tabs.map(({ label, code }) => ({
						type: "codePanel",
						data: { hName: "div" },
						children: [
							{ type: "strong", children: [{ type: "text", value: label }] },
							code,
						],
					}));
					return SKIP;
				}
				node.data ||= {};
				node.attributes ||= {};
				if (
					node.children.length > 0 &&
					node.children[0].data &&
					node.children[0].data.directiveLabel
				) {
					// Add a flag to the node to indicate that it has a directive label
					node.attributes["has-directive-label"] = true;
				}
				const hast = h(node.name, node.attributes);

				node.data.hName = hast.tagName;
				node.data.hProperties = hast.properties;
			}
		});
	};
}
