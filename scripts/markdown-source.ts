import { sep } from "node:path";
import {
	createMarkdownProcessor,
	type MarkdownRenderer,
	parseFrontmatter,
	type RemarkPlugin,
} from "@astrojs/markdown-remark";
import { slug } from "github-slugger";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";

// Match the glob loader's entry IDs, including nested index.md files.
export function postId(file: string, frontmatter: Record<string, unknown>) {
	if (frontmatter.slug) return String(frontmatter.slug);
	return file
		.replace(/\.mdx?$/, "")
		.split(sep)
		.map((part) => slug(part))
		.join("/")
		.replace(/\/index$/, "");
}

// Capture the remark tree before GitHub alerts lose their source positions
// in the site's blockquote-to-directive transform. Keep state per render.
let processor: Promise<MarkdownRenderer> | undefined;
const captureTree: RemarkPlugin = () => (tree, file) => {
	file.data.astro ??= {};
	file.data.astro.frontmatter ??= {};
	file.data.astro.frontmatter.tree = tree;
};

export async function parseMarkdown(
	source: string,
	{
		isPost,
		includeDrafts = false,
	}: { isPost: boolean; includeDrafts?: boolean },
) {
	const { frontmatter, content } = parseFrontmatter(source, {
		frontmatter: "empty-with-spaces",
	});
	if (isPost && frontmatter.draft === true && !includeDrafts) return null;

	// Astro trims the body before remark runs. Report positions in the file.
	const body = content.trim();
	const trimmedLines =
		content.slice(0, content.length - content.trimStart().length).split("\n")
			.length - 1;
	processor ??= createMarkdownProcessor({
		syntaxHighlight: false,
		remarkPlugins: [remarkMath, remarkDirective, captureTree],
	});
	const renderer = await processor;
	const { metadata } = await renderer.render(body);
	return { frontmatter, body, trimmedLines, tree: metadata.frontmatter.tree };
}
