import { getSortedPosts } from "@utils/content-utils";
import { CARD_IMAGE, getPostCard, type PostCard } from "@utils/seo/post-card";
import { renderPostCard } from "@utils/seo/render-post-card";
import type { APIContext } from "astro";
import artwork from "@/assets/post-card.svg?raw";
import { siteConfig } from "@/config";

export async function getStaticPaths() {
	const paths = [];
	for (const locale of ["ja", "en"] as const) {
		for (const post of await getSortedPosts(locale)) {
			if (locale === "en" && !post.hasEnglish) continue;
			const result = getPostCard(post, siteConfig.title);
			if (result) {
				paths.push({
					params: { key: result.key },
					props: { card: result.card },
				});
			}
		}
	}
	return paths;
}

export async function GET({ props }: APIContext<{ card: PostCard }>) {
	const png = await renderPostCard(props.card, artwork);
	return new Response(new Uint8Array(png), {
		headers: { "Content-Type": CARD_IMAGE.type },
	});
}
