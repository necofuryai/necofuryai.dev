import { h } from "hastscript";
import { SKIP, visit } from "unist-util-visit";
import {
	getDiagram,
	parseDiagramDirective,
} from "../utils/diagrams/registry.ts";

function diagramNode(node, file) {
	const { start, end } = node.position;
	const raw = file.value.slice(start.offset, end.offset);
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
				// biome-ignore lint/suspicious/noAssignInExpressions: <check later>
				const data = node.data || (node.data = {});
				node.attributes = node.attributes || {};
				if (
					node.children.length > 0 &&
					node.children[0].data &&
					node.children[0].data.directiveLabel
				) {
					// Add a flag to the node to indicate that it has a directive label
					node.attributes["has-directive-label"] = true;
				}
				const hast = h(node.name, node.attributes);

				data.hName = hast.tagName;
				data.hProperties = hast.properties;
			}
		});
	};
}
