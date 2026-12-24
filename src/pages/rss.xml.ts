import { render } from "astro:content";
import rss from "@astrojs/rss";
import { getLocale } from "@i18n/translation";
import { getSortedBits, getSortedPosts } from "@utils/content-utils";
import {
	renderFeedContent,
	stripInvalidXmlChars,
} from "@utils/rss-content.mjs";
import { getBitUrlBySlug, getPostUrlBySlug } from "@utils/url-utils";
import type { APIContext } from "astro";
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
	const items = await Promise.all(
		entries.map(async (entry) => {
			const isBit = entry.collection === "bits";
			const link = isBit
				? getBitUrlBySlug(entry.slug, locale)
				: getPostUrlBySlug(entry.slug, locale);
			const metadata = isBit
				? (await render(entry)).remarkPluginFrontmatter
				: undefined;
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
