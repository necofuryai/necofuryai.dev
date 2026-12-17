import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import {
	DEFAULT_OG_IMAGE,
	resolveOgImage as resolveOgImageWith,
} from "./og-image.mjs";

export { DEFAULT_OG_IMAGE };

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

// og:image / JSON-LD 用にカバー画像を絶対 URL へ解決する。
// 相対パスのカバー (astro:assets がビルド時に解決するもの) は head からは
// 参照できないため、デフォルト OG 画像にフォールバックする。判定は単体テストの
// ため og-image.mjs に置いている。寸法と代替テキストが分かるのはデフォルト画像だけ
export function resolveOgImage(
	image: string | undefined,
	site: URL | undefined,
) {
	return resolveOgImageWith(image, site, url);
}

export function resolveOgImageUrl(
	image: string | undefined,
	site: URL | undefined,
): string | undefined {
	return resolveOgImage(image, site)?.url;
}
