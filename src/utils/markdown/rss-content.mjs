import MarkdownIt from "markdown-it";
import container from "markdown-it-container";
import sanitizeHtml from "sanitize-html";
import { SPONSORED_LINK_DOMAINS } from "../../constants/sponsored-domains.mjs";
import { mermaidLabels } from "../diagrams/mermaid.mjs";
import { getDiagram, parseDiagramDirective } from "../diagrams/registry.ts";
import { parseCodeTab } from "./code-group.mjs";
import { parseGitHubDirective } from "./github-card.ts";
import { listDirectives } from "./markdown-directives.mjs";
import { figureCaption } from "./markdown-images.mjs";

/*
 * RSS renders post bodies with markdown-it instead of the site's unified
 * pipeline (per Astro's recommended feed setup), so the pieces that must not
 * be lost in feeds are reproduced here: the legal promotion notice, the
 * rel="sponsored" marking, and plain-HTML fallbacks for custom directives.
 */

const ADMONITION_NAMES = ["note", "tip", "important", "warning", "caution"];

const PROMOTION_NOTICE_HTML =
	"<p>本記事はプロモーション (紹介リンク) を含みます</p>\n";

const parser = new MarkdownIt();

// Match by original path, not position: Markdown and HTML can contain
// different numbers of images, and a file can appear more than once.
export function feedImageSources(html, paths) {
	const sources = new Map();
	sanitizeHtml(html, {
		transformTags: {
			img(tagName, attribs) {
				const key = paths[Number(attribs["data-feed-image"])];
				if (key && attribs.src) sources.set(key, attribs.src);
				return { tagName, attribs };
			},
		},
	});
	return sources;
}

// markdown-it has no remark-math equivalent here, and HTML is disabled.
// Keep examples inside formulas or raw code blocks literal in the feed.
parser.block.ruler.before(
	"fence",
	"literal_directive_examples",
	(state, line, end, silent) => {
		if (state.sCount[line] - state.blkIndent >= 4) return false;
		const readLine = (i) =>
			state.src.slice(state.bMarks[i] + state.tShift[i], state.eMarks[i]);
		const opening = readLine(line).trimEnd();
		const fence = opening.match(/^(\${2,})[^$]*$/)?.[1];
		const tag = opening.match(/^<(pre|code)(?:\s[^>]*)?>$/i)?.[1];
		const endMarker = tag ? `</${tag.toLowerCase()}>` : "-->";
		const comment = opening.startsWith("<!--") && !opening.includes("-->");
		if (!fence && !tag && !comment) return false;
		let containsDirective = false;
		for (let i = line + 1; i < end; i++) {
			const part = readLine(i);
			const closed = fence
				? part.startsWith(fence) && /^\$+\s*$/.test(part)
				: part.trimEnd().toLowerCase() === endMarker;
			if (closed) {
				if (!containsDirective) return false;
				if (silent) return true;
				state.push("paragraph_open", "p", 1);
				state.push("text", "", 0).content = state.getLines(
					line,
					i + 1,
					state.blkIndent,
					false,
				);
				state.push("paragraph_close", "p", -1);
				state.line = i + 1;
				return true;
			}
			if (
				parseDiagramDirective(part) ||
				parseGitHubDirective(part) ||
				/^(?:`{3,}|~{3,})[ \t]*mermaid(?:\s|$)/.test(part) ||
				/^:{3,}figure\[/.test(part) ||
				/^:{3,}(?:code-group|image-grid)\s*$/.test(part) ||
				listDirectives.has(part.match(/^:{3,}([\w-]+)\s*$/)?.[1])
			)
				containsDirective = true;
		}
		return false;
	},
	{ alt: ["paragraph"] },
);

// Use a block rule so markdown-it keeps code samples literal and handles
// the indentation of directives inside lists and quotations.
parser.block.ruler.before(
	"fence",
	"standalone_directive",
	(state, line, _end, silent) => {
		if (state.sCount[line] - state.blkIndent >= 4) return false;
		const start = state.bMarks[line] + state.tShift[line];
		const source = state.src.slice(start, state.eMarks[line]);
		const repo = parseGitHubDirective(source);
		const diagram = getDiagram(parseDiagramDirective(source), state.env.locale);
		if (!repo && !diagram) return false;
		if (silent) return true;

		const token = state.push(repo ? "github" : "diagram", "p", 0);
		token.meta = repo ?? diagram;
		token.map = [line, line + 1];
		state.line = line + 1;
		return true;
	},
	{ alt: ["paragraph", "reference", "blockquote", "list"] },
);
parser.renderer.rules.github = (tokens, index) => {
	const repo = parser.utils.escapeHtml(tokens[index].meta);
	return `<p><a href="https://github.com/${repo}">${repo}</a></p>\n`;
};
parser.renderer.rules.diagram = (
	tokens,
	index,
	_options,
	{ locale, postUrl },
) => {
	const { title, summary } = tokens[index].meta;
	const { escapeHtml } = parser.utils;
	const label =
		locale === "en"
			? "Explore the interactive diagram in the article"
			: "記事で図解を操作する";
	const link = postUrl
		? `<br><a href="${escapeHtml(postUrl.href)}">${label}</a>`
		: "";
	return `<p><strong>${escapeHtml(title)}</strong><br>${escapeHtml(summary)}${link}</p>\n`;
};

parser.use(container, "figure", {
	validate: (params) => Boolean(figureCaption(params)),
	render(tokens, index, _options, env) {
		if (tokens[index].nesting === 1) {
			env.caption = figureCaption(tokens[index].info);
			return "<figure>\n";
		}
		return `<figcaption>${parser.utils.escapeHtml(env.caption)}</figcaption>\n</figure>\n`;
	},
});

// Keep the original order of lists and images without layout-specific markup.
for (const name of [...listDirectives.keys(), "image-grid"]) {
	parser.use(container, name, {
		validate: (params) => params.trimEnd() === name,
		render: () => "",
	});
}

// Feed readers get a labeled sequence. The per-render environment prevents
// group state from leaking between entries.
parser.use(container, "code-group", {
	validate: (params) => params.trimEnd() === "code-group",
	render(tokens, index, _options, env) {
		env.inCodeGroup = tokens[index].nesting === 1;
		return "";
	},
});
// Feed readers cannot reliably show SVG data URLs. Preserve the source
// even if the reader strips links, and keep the feed free of diagram assets.
function mermaidFallback(source, { locale, postUrl }) {
	const { title, description } = mermaidLabels(source);
	const { escapeHtml } = parser.utils;
	const label =
		locale === "en" ? "View the diagram on the site" : "サイトで図を見る";
	const summary = description ? `<br>${escapeHtml(description)}` : "";
	const link = postUrl
		? `<br><a href="${escapeHtml(postUrl.href)}">${label}</a>`
		: "";
	return `<p><strong>${escapeHtml(title || "Mermaid")}</strong>${summary}${link}</p>\n`;
}

const renderFence = parser.renderer.rules.fence;
parser.renderer.rules.fence = (tokens, index, options, env, self) => {
	const code = renderFence(tokens, index, options, env, self);
	const info = parser.utils.unescapeAll(tokens[index].info).trim();
	if (!env.inCodeGroup) {
		return /^mermaid(?:\s|$)/.test(info)
			? mermaidFallback(tokens[index].content, env) + code
			: code;
	}
	const tab = parseCodeTab(info.replace(/^\S+\s+/, ""));
	return tab
		? `<p><strong>${parser.utils.escapeHtml(tab.label)}</strong></p>\n${code}`
		: code;
};

for (const name of ADMONITION_NAMES) {
	parser.use(container, name, {
		render(tokens, idx) {
			if (tokens[idx].nesting === 1) {
				// Feed readers strip classes, so use semantic markup only.
				return `<blockquote><p><strong>${name.toUpperCase()}</strong></p>\n`;
			}
			return "</blockquote>\n";
		},
	});
}

const sponsoredDomains = new Set(
	SPONSORED_LINK_DOMAINS.map((domain) => domain.toLowerCase()),
);

function markSponsoredLink(tagName, attribs) {
	const href = attribs.href;
	if (typeof href === "string") {
		let hostname;
		try {
			hostname = new URL(href).hostname;
		} catch {
			hostname = "";
		}
		if (sponsoredDomains.has(hostname)) {
			return {
				tagName,
				attribs: {
					...attribs,
					rel: "sponsored nofollow noopener",
					target: "_blank",
				},
			};
		}
	}
	return { tagName, attribs };
}

// An excerpt may contain the same terminal control characters as the body.
export function stripInvalidXmlChars(str) {
	// Keep tabs and line breaks in Markdown. Strip other controls and BMP noncharacters.
	return str.replace(/(?![\t\n\r])\p{Cc}|[\uFDD0-\uFDEF\uFFFE\uFFFF]/gu, "");
}

function replaceThreadMarkers(markdown, markerLines) {
	if (!markerLines?.length) return markdown;
	// Astro trims the body before remark runs. Keep a single Markdown
	// document so reference links still resolve across parts.
	const lines = markdown.trim().split(/\r\n?|\n/);
	for (const line of markerLines) lines[line - 1] = "\n***\n";
	return lines.join("\n");
}

/**
 * Renders a post or a complete Bit thread to sanitized feed HTML.
 *
 * @param {string} markdown
 * @param {{ promotion?: boolean, locale?: "ja" | "en", postUrl?: URL, threadMarkerLines?: number[], images?: ReadonlyMap<string, string> }} [options]
 * @returns {string}
 */
export function renderFeedContent(markdown, options = {}) {
	const source = stripInvalidXmlChars(
		replaceThreadMarkers(markdown, options.threadMarkerLines),
	);
	const body = parser.render(source, {
		locale: options.locale ?? "ja",
		postUrl: options.postUrl,
	});
	const html = sanitizeHtml(body, {
		allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
		allowedAttributes: {
			...sanitizeHtml.defaults.allowedAttributes,
			ol: ["start"],
			a: ["href", "name", "target", "rel"],
		},
		transformTags: {
			a: markSponsoredLink,
			img(tagName, attribs) {
				if (options.postUrl && attribs.src) {
					const src =
						options.images?.get(decodeURI(attribs.src)) ?? attribs.src;
					attribs.src = new URL(src, options.postUrl).href;
				}
				return { tagName, attribs };
			},
		},
	});
	if (!options.promotion) return html;
	const translation =
		options.locale === "en"
			? "<p>This post contains promotional referral links.</p>\n"
			: "";
	return translation + PROMOTION_NOTICE_HTML + html;
}
