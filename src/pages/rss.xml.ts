import { render } from "astro:content";
import rss from "@astrojs/rss";
import { getLocale } from "@i18n/translation";
import { getSortedBits, getSortedPosts } from "@utils/content-utils";
import {
	feedImageSources,
	renderFeedContent,
	stripInvalidXmlChars,
} from "@utils/markdown/rss-content.mjs";
import { getBitUrlBySlug, getPostUrlBySlug } from "@utils/url-utils";
import type { APIContext } from "astro";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { siteConfig } from "@/config";

export async function GET(context: APIContext): Promise<Response> {
	const locale = getLocale(context.url);
	const site = new URL(
		locale === "en" ? "/en/" : "/",
		context.site ?? "https://necofuryai.dev",
	);
	const [posts, bits] = await Promise.all([
		getSortedPosts(locale, false),
		getSortedBits(locale, false),
	]);
	const entries = [...posts, ...bits]
		.filter((entry) => locale === "ja" || entry.hasEnglish)
		.sort((a, b) => b.data.published.getTime() - a.data.published.getTime());
	let container: Promise<AstroContainer> | undefined;
	const items = await Promise.all(
		entries.map(async (entry) => {
			const isBit = entry.collection === "bits";
			const link = isBit
				? getBitUrlBySlug(entry.slug, locale)
				: getPostUrlBySlug(entry.slug, locale);
			const paths = entry.rendered?.metadata?.imagePaths;
			const rendered = isBit || paths?.length ? await render(entry) : undefined;
			const metadata = rendered?.remarkPluginFrontmatter;
			let images: Map<string, string> | undefined;
			if (paths?.length && rendered) {
				// Reuse Astro's final URLs, including the hash and image format.
				container ??= AstroContainer.create();
				const renderer = await container;
				const html = await renderer.renderToString(rendered.Content);
				images = feedImageSources(html, paths);
			}
			return {
				title: stripInvalidXmlChars(entry.data.title),
				pubDate: entry.data.published,
				description: stripInvalidXmlChars(
					isBit ? metadata?.excerpt || "" : entry.data.description,
				),
				link,
				content: renderFeedContent(entry.body ?? "", {
					promotion: entry.data.promotion,
					locale,
					postUrl: new URL(link, site),
					images,
					threadMarkerLines: metadata?.threadMarkerLines,
				}),
			};
		}),
	);

	return rss({
		title: siteConfig.title,
		description:
			locale === "en" ? "necofuryai’s tech blog" : siteConfig.subtitle,
		site,
		items,
		customData: `<language>${locale}</language>`,
	});
}
