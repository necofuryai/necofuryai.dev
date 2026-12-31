import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "@astrojs/markdown-remark";
import MarkdownIt from "markdown-it";
import { postId } from "../../scripts/markdown-source.ts";

type Source = {
	file: string;
	title: string;
	image: string;
	published: Date;
	updated?: Date;
	lang: string;
	pinned: boolean;
	reactionId?: string;
	discussionNumber?: number;
	tags: string[];
	category: string | null;
	series?: { id: string; order: number; title?: string; titleEn?: string };
	heading?: string;
};

// Check the feed body when the first heading is plain text. A heading
// inside a code sample must not be mistaken for the article's heading.
const markdown = new MarkdownIt();
function firstHeading(content: string) {
	const tokens = markdown.parse(content, {});
	const start = tokens.findIndex((token) => token.type === "heading_open");
	if (start === -1) return;
	const children = tokens[start + 1]?.children;
	if (children?.length === 1 && children[0].type === "text") {
		return children[0].content;
	}
}

// The sitemap already depends on the English RSS feed. Derive expectations
// for both from the manuscripts, independently of the site's publication code.
export function readPostSources(
	root = fileURLToPath(new URL("../../src/content/posts/", import.meta.url)),
) {
	const files = new Map<string, string>();
	const published = new Map<string, Source>();
	const slugs = new Set<string>();
	for (const file of globSync("**/*.{md,mdx}", { cwd: root })) {
		const { frontmatter, content } = parseFrontmatter(
			readFileSync(join(root, file), "utf8"),
		);
		const id = postId(file, frontmatter);
		if (files.has(id)) {
			throw new Error(
				`Duplicate post ID "${id}": ${files.get(id)} and ${file}`,
			);
		}
		files.set(id, file);
		slugs.add(id.replace(/^en\//, ""));
		if (frontmatter.draft === true) continue;
		published.set(id, {
			file,
			title: frontmatter.title,
			image: frontmatter.image ?? "",
			published: frontmatter.published,
			updated: frontmatter.updated,
			pinned: frontmatter.pinned === true,
			reactionId: frontmatter.reactionId?.toLowerCase(),
			discussionNumber: frontmatter.discussionNumber,
			tags: frontmatter.tags ?? [],
			category: frontmatter.category ?? null,
			series: frontmatter.series,
			heading: firstHeading(content),
			lang: (frontmatter.lang || (id.startsWith("en/") ? "en" : "ja")).replace(
				"_",
				"-",
			),
		});
	}

	// Keep hidden slugs so that both routes can be checked for a real 404.
	return [...slugs].sort().map((slug) => {
		const ja = published.get(slug);
		const en = ja && published.get(`en/${slug}`);
		return { slug, ja, en };
	});
}
