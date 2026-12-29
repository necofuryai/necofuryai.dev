import { getSortedBits } from "@utils/content-utils";
import { getBitCard } from "@utils/seo/post-card";
import { siteConfig } from "@/config";

export { GET } from "../post-cards/[key].png";

export async function getStaticPaths() {
	const paths = [];
	for (const locale of ["ja", "en"] as const) {
		for (const entry of await getSortedBits(locale, false)) {
			if (locale === "en" && !entry.hasEnglish) continue;
			const { key, card } = getBitCard(entry, siteConfig.title);
			paths.push({ params: { key }, props: { card } });
		}
	}
	return paths;
}
