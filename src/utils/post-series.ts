import { z } from "astro/zod";
import type { Locale } from "../i18n/translation.ts";
import type { PostForList } from "./content-utils.ts";

const title = z.string().trim().min(1);
export const seriesSchema = z.strictObject({
	id: z
		.string()
		.max(255)
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	order: z.number().int().positive(),
	title: title.optional(),
	titleEn: title.optional(),
});

type Membership = z.infer<typeof seriesSchema>;
type Member = { slug: string; data: { series?: Membership } };

// The checker and the build enforce the same constraints. An author can
// supply a title once, or repeat it verbatim in several installments.
export function groupSeries<T extends Member>(posts: T[]) {
	const groups = new Map<
		string,
		{
			title?: string;
			titleEn?: string;
			parts: Map<number, T>;
		}
	>();
	for (const post of posts) {
		const series = post.data.series;
		if (!series) continue;
		const { id, order } = series;
		let group = groups.get(id);
		if (!group) {
			group = { parts: new Map() };
			groups.set(id, group);
		}
		const previous = group.parts.get(order);
		if (previous) {
			throw new Error(
				`シリーズ「${id}」の第${order}回が ${previous.slug} と ${post.slug} で重複しています。`,
			);
		}
		for (const field of ["title", "titleEn"] as const) {
			const value = series[field];
			if (!value) continue;
			if (group[field] && group[field] !== value) {
				throw new Error(
					`シリーズ「${id}」の ${field} が一致しません。記事 ${post.slug} を確認してください。`,
				);
			}
			group[field] = value;
		}
		group.parts.set(order, post);
	}
	return groups;
}

export type SeriesPart = {
	order: number;
	slug: string;
	title: string;
	hasEnglish: boolean;
	published: Date;
};

export type PostSeries = {
	id: string;
	title: string;
	lang: Locale;
	parts: SeriesPart[];
	latest: Date;
};

export function buildPostSeries(posts: PostForList[], locale: Locale) {
	const groups = groupSeries(posts.filter((post) => !post.data.draft));
	const series = new Map<string, PostSeries>();
	for (const [id, group] of groups) {
		const parts = Array.from(group.parts, ([order, post]) => ({
			order,
			slug: post.slug,
			title: post.data.title,
			hasEnglish: post.hasEnglish,
			published: post.data.published,
		})).sort((a, b) => a.order - b.order);
		const english = locale === "en" ? group.titleEn : undefined;
		series.set(id, {
			id,
			title: english ?? group.title ?? id,
			lang: english || !group.title ? locale : "ja",
			parts,
			latest: new Date(
				Math.max(...parts.map((part) => part.published.getTime())),
			),
		});
	}
	return series;
}

export function seriesNeighbors(series: PostSeries, slug: string) {
	const index = series.parts.findIndex((part) => part.slug === slug);
	if (index === -1) return;
	return {
		current: series.parts[index],
		previous: series.parts[index - 1],
		next: series.parts[index + 1],
	};
}
