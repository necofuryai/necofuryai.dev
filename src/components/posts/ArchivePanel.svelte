<script lang="ts">

import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import {
	type ArchiveFilter,
	filterArchivePosts,
	formatArchiveDate,
	groupArchivePostsByYear,
	parseArchiveFilter,
} from "@utils/archive-utils.mjs";
import { getPostUrlBySlug, localizedPath } from "@utils/url-utils";
import { onMount } from "svelte";

interface Post {
	slug: string;
	hasEnglish: boolean;
	data: {
		title: string;
		tags: string[];
		category: string | null;
		published: Date;
	};
}

interface Props {
	locale: Locale;
	sortedPosts?: Post[];
}

const { sortedPosts = [], locale }: Props = $props();

// 初期描画 (SSR とハイドレーション初回) は全記事を UTC 基準で表示し、クエリ文字列の
// 絞り込みはハイドレーション後の onMount で反映する。トップレベルで window を参照せず、
// SSR とクライアント初回描画の DOM を一致させるため。
let filter = $state<ArchiveFilter>();

const matches = $derived(filterArchivePosts(sortedPosts, filter));
const groups = $derived(groupArchivePostsByYear(matches));

function postCount(count: number) {
	const key = count === 1 ? I18nKey.postCount : I18nKey.postsCount;
	return `${count} ${i18n(key, locale)}`;
}

function formatTag(tagList: string[]) {
	return tagList.map((t) => `#${t}`).join(" ");
}

onMount(() => {
	const nextFilter = parseArchiveFilter(window.location.search);
	if (
		nextFilter.tags.length > 0 ||
		nextFilter.categories.length > 0 ||
		nextFilter.uncategorized
	) {
		filter = nextFilter;
	}
});
</script>

{#snippet criterion(label: string, values: string[])}
    {#if values.length}
        <li class="flex min-w-0 flex-wrap items-center gap-2">
            <span>{label}</span>
            {#each new Set(values) as value, index (value)}
                {#if index > 0}<span>{locale === "ja" ? "または" : "or"}</span>{/if}
                <bdi class="static-label max-w-full [overflow-wrap:anywhere]">
                    {value.trim() ? value : locale === "ja" ? "（空欄）" : "(empty)"}
                </bdi>
            {/each}
        </li>
    {/if}
{/snippet}

<div class="card-base px-8 py-6">
    {#if filter}
        <section aria-labelledby="archive-filter-heading" class="text-sm text-75" data-pagefind-ignore>
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 id="archive-filter-heading" class="text-lg font-bold text-90">
                        {locale === "ja" ? "絞り込み条件" : "Active filters"}
                    </h2>
                    <span role="status" class="tabular-nums">{postCount(matches.length)}</span>
                </div>
                <a href={localizedPath("/archive/", locale)}
                   class="btn-regular min-h-[44px] rounded-lg px-3 font-medium focus-visible:outline-2 focus-visible:outline-[var(--primary-text)]">
                    {locale === "ja" ? "絞り込みを解除" : "Clear filters"}
                </a>
            </div>
            <ul class="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                {@render criterion(i18n(I18nKey.tags, locale), filter.tags)}
                {@render criterion(i18n(I18nKey.categories, locale), filter.categories)}
                {#if filter.uncategorized}
                    <li class="static-label">{i18n(I18nKey.uncategorized, locale)}</li>
                {/if}
            </ul>
            {#if !matches.length}
                <p class="mt-4">
                    {locale === "ja"
                        ? "条件に合う記事はありません。絞り込みを解除すると、すべての記事を表示できます。"
                        : "No posts match these filters. Clear the filters to see all posts."}
                </p>
            {/if}
        </section>
    {/if}
    {#each groups as group (group.year)}
        <div>
            <div class="flex flex-row w-full items-center h-[3.75rem]">
                <div class="w-[15%] md:w-[10%] transition text-2xl font-bold text-right text-75">
                    {group.year}
                </div>
                <div class="w-[15%] md:w-[10%]">
                    <div
                            class="h-3 w-3 bg-none rounded-full outline outline-[var(--primary)] mx-auto
                  -outline-offset-[2px] z-50 outline-3"
                    ></div>
                </div>
                <div class="w-[70%] md:w-[80%] transition text-left text-muted">
                    {postCount(group.posts.length)}
                </div>
            </div>

            {#each group.posts as post (post.slug)}
                {const fallback = $derived(locale === "en" && !post.hasEnglish)}
                <a
                        href={getPostUrlBySlug(post.slug, locale)}
                        aria-label={fallback ? `${post.data.title} (Japanese only)` : post.data.title}
                        class="group btn-plain block! h-10 w-full rounded-lg hover:text-[initial]"
                >
                    <div class="flex flex-row justify-start items-center h-full">
                        <!-- date -->
                        <div class="w-[15%] md:w-[10%] transition text-sm text-right text-muted">
                            {formatArchiveDate(post.data.published)}
                        </div>

                        <!-- dot and line -->
                        <div class="w-[15%] md:w-[10%] relative dash-line h-full flex items-center">
                            <div
                                    class="transition-all mx-auto w-1 h-1 rounded-sm group-hover:h-5
                       bg-[oklch(0.5_0.05_var(--hue))] group-hover:bg-[var(--primary)]
                       outline outline-4 z-50
                       outline-[var(--card-bg)]
                       group-hover:outline-[var(--btn-plain-bg-hover)]
                       group-active:outline-[var(--btn-plain-bg-active)]"
                            ></div>
                        </div>

                        <!-- post title -->
                        <div
                                class="w-[70%] md:max-w-[65%] md:w-[65%] text-left font-bold
                     group-hover:translate-x-1 transition-all group-hover:text-[var(--primary-text)]
                     text-75 pr-8 whitespace-nowrap text-ellipsis overflow-hidden"
                        >
                            <span lang={fallback ? "ja" : locale}>{post.data.title}</span>
                            {#if fallback}<span class="text-sm font-normal"> (Japanese only)</span>{/if}
                        </div>

                        <!-- tag list -->
                        <div
                                class="hidden md:block md:w-[15%] text-left text-sm transition
                     whitespace-nowrap text-ellipsis overflow-hidden text-muted"
                        >
                            {formatTag(post.data.tags)}
                        </div>
                    </div>
                </a>
            {/each}
        </div>
    {/each}
</div>
