import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import type { LocalizedBit } from "./localized-posts";
import {
	DEFAULT_OG_IMAGE,
	resolveOgImage as resolveOgImageWith,
} from "./seo/og-image.mjs";

export { DEFAULT_OG_IMAGE };
export type OgImageSource = string | typeof DEFAULT_OG_IMAGE;

export function pathsEqual(path1: string, path2: string): boolean {
	const normalizedPath1 = path1.replace(/^\/|\/$/g, "").toLowerCase();
	const normalizedPath2 = path2.replace(/^\/|\/$/g, "").toLowerCase();
	return normalizedPath1 === normalizedPath2;
}

function joinUrl(...parts: string[]): string {
	const joined = parts.join("/");
	return joined.replace(/\/+/g, "/");
}

// Localize site pages, never static assets or external URLs.
export function localizedPath(path: string, locale: Locale): string {
	const base = path.replace(/^\/en(?=\/|$)/, "") || "/";
	return url(locale === "en" ? `/en${base}` : base);
}

export function getPostUrlBySlug(slug: string, locale: Locale): string {
	return localizedPath(`/posts/${slug}/`, locale);
}

export function getSeriesUrl(id: string, locale: Locale): string {
	return localizedPath(`/series/${id}/`, locale);
}

export function getBitUrlBySlug(slug: string, locale: Locale): string {
	return localizedPath(`/bits/${slug}/`, locale);
}

export function bitPermalink(
	entry: Pick<LocalizedBit, "slug" | "hasEnglish">,
	locale: Locale,
	site: URL | undefined,
) {
	return new URL(
		getBitUrlBySlug(entry.slug, entry.hasEnglish ? locale : "ja"),
		site,
	).href;
}

export function getTagUrl(tag: string, locale: Locale): string {
	const archive = localizedPath("/archive/", locale);
	return tag ? `${archive}?tag=${encodeURIComponent(tag.trim())}` : archive;
}

export function getCategoryUrl(
	category: string | null,
	locale: Locale,
): string {
	const archive = localizedPath("/archive/", locale);
	if (
		!category ||
		category.trim() === "" ||
		category.trim().toLowerCase() ===
			i18n(I18nKey.uncategorized, locale).toLowerCase()
	)
		return `${archive}?uncategorized=true`;
	return `${archive}?category=${encodeURIComponent(category.trim())}`;
}

export function getDir(path: string): string {
	const lastSlashIndex = path.lastIndexOf("/");
	if (lastSlashIndex < 0) {
		return "/";
	}
	return path.substring(0, lastSlashIndex + 1);
}

export function url(path: string): string {
	return joinUrl("", import.meta.env.BASE_URL, path);
}

// Only the site's default image and generated article cards have known metadata.
export function resolveOgImage(
	image: OgImageSource | undefined,
	site: URL | undefined,
) {
	const path = typeof image === "string" ? image : image?.path;
	const resolved = resolveOgImageWith(path, site, url);
	if (!resolved) return;
	const metadata = resolved.isDefault
		? DEFAULT_OG_IMAGE
		: typeof image === "object"
			? image
			: undefined;
	return { ...resolved, metadata };
}

export function resolveOgImageUrl(
	image: OgImageSource | undefined,
	site: URL | undefined,
): string | undefined {
	return resolveOgImage(image, site)?.url;
}
