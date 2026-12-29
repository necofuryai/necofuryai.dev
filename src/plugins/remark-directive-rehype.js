import { h } from "hastscript";
import remarkDirective from "remark-directive";
import { SKIP, visit } from "unist-util-visit";
import { parseCodeGroup } from "../utils/code-group.mjs";
import {
	getDiagram,
	parseDiagramDirective,
} from "../utils/diagrams/registry.ts";
import { parseGitHubDirective } from "../utils/github-card.ts";
import {
	listDirectives,
	parseListDirective,
} from "../utils/markdown-directives.mjs";
import { imageDirectiveParser } from "../utils/markdown-images.mjs";

function directiveSource(node, file) {
	const { start, end } = node.position;
	return file.value.slice(start.offset, end.offset);
}

// Only :: leaves and ::: containers are supported. The inline tokenizer
// consumes ":15" in 10:15 before the image alt becomes a string, too early
// to restore it in a tree transform. Keep the plugin's block syntax only.
export function remarkBlockDirectives() {
	remarkDirective.call(this);
	const extensions = this.data("micromarkExtensions");
	const { flow } = extensions.pop();
	extensions.push({ flow });
}

export function contentLocale(file) {
	const lang = file.data.astro.frontmatter.lang;
	const english = lang
		? /^en(?:$|[-_])/i.test(lang)
		: /[/\\](posts|spec|bits)[/\\]en[/\\]/.test(file.path);
	return english ? "en" : "ja";
}

function diagramNode(node, file) {
	const raw = directiveSource(node, file);
	const id = node.type === "leafDirective" && parseDiagramDirective(raw);
	const diagram = getDiagram(id, contentLocale(file));
	// Keep typos visible in drafts. The published-source check reports them.
	if (!diagram)
		return { hName: "code", hChildren: [{ type: "text", value: raw }] };
	return {
		hName: "article-diagram",
		hProperties: { className: ["not-prose"], dataDiagram: id },
		hChildren: [h("strong", diagram.title), h("p", diagram.summary)],
	};
}

// Astro collects images after the user remark plugins. Keep each image or
// reference node intact so it goes through the usual asset pipeline.
function imageFigure(image, caption) {
	const children = [image];
	if (caption) {
		children.push({
			type: "figureCaption",
			data: { hName: "figcaption" },
			children: [{ type: "text", value: caption }],
		});
	}
	return {
		type: "articleFigure",
		data: { hName: "figure", hProperties: { className: ["article-figure"] } },
		children,
	};
}

export function parseDirectiveNode() {
	return (tree, file) => {
		// Astro also processes drafts and caches the HTML between builds.
		// Leave the lookup to the pages that actually render these entries.
		const githubRepos = [];
		file.data.astro.frontmatter.githubRepos = githubRepos;
		const parseImage = imageDirectiveParser(tree);
		visit(tree, (node, index, parent) => {
			if (
				node.type === "containerDirective" ||
				node.type === "leafDirective" ||
				node.type === "textDirective"
			) {
				if (node.name === "figure" || node.name === "image-grid") {
					const parsed = parseImage(node, directiveSource(node, file));
					if (parsed.image) {
						parent.children[index] = imageFigure(parsed.image, parsed.caption);
						return SKIP;
					}
					if (parsed.items) {
						node.data = {
							hName: "div",
							hProperties: { className: ["article-image-grid"] },
						};
						node.children = parsed.items.map((item) =>
							item.type === "containerDirective" ? item : imageFigure(item),
						);
					} else {
						node.data = {
							hName: node.type === "textDirective" ? "span" : "div",
						};
					}
					return;
				}
				const kind = listDirectives.get(node.name);
				if (kind) {
					const { list } = parseListDirective(
						node,
						directiveSource(node, file),
					);
					if (!list) {
						node.data = {
							hName: node.type === "textDirective" ? "span" : "div",
						};
						return;
					}
					// Keep native list numbering and visit nested Markdown normally.
					list.data = {
						hProperties: {
							className: [`article-${node.name}`],
							role: "list",
							ariaLabel: kind[contentLocale(file)],
						},
					};
					parent.children[index] = list;
					return [SKIP, index];
				}
				if (node.name === "github") {
					const raw = directiveSource(node, file);
					const repo =
						node.type === "leafDirective" && parseGitHubDirective(raw);
					if (!repo) {
						node.data = {
							hName: "code",
							hChildren: [{ type: "text", value: raw }],
						};
						return SKIP;
					}
					const link = file.data.astro.frontmatter.draft === true;
					node.data = {
						hName: link ? "a" : "github-card",
						hProperties: link
							? { href: `https://github.com/${repo}` }
							: { dataCard: githubRepos.length },
						hChildren: [{ type: "text", value: repo }],
					};
					if (!link) githubRepos.push(repo);
					return SKIP;
				}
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
