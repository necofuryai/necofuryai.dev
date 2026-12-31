<script lang="ts">
import { mount, onMount, type Snippet, unmount, untrack } from "svelte";
import { PAGE_SIZE } from "../../constants/constants";
import { bitText } from "../../i18n/bits";
import { reactionText } from "../../i18n/reactions";
import type { Locale } from "../../i18n/translation";
import {
	type BitFilters,
	bitSearch,
	bitTags,
	filterBits,
	parseBitFilters,
} from "../../utils/bits/bit-filters";
import { getRanking, getReactions, ReactionError, type ReactionItem } from "../../utils/reactions/client";
import type { reactionIcons } from "../../utils/reactions/icons";
import ReactionBar from "../reactions/ReactionBar.svelte";

type Card = {
	element: HTMLElement;
	tags: string[];
	published: number;
	pinned: boolean;
	dateOrder: number;
	id: string;
	target: HTMLElement | null;
};

const { locale, icons, children }: { locale: Locale; icons: typeof reactionIcons; children: Snippet } = $props();
const text = $derived(bitText[locale]);
const reactions = $derived(reactionText[locale]);
let list: HTMLDivElement;
let sortSelect = $state<HTMLSelectElement | null>(null);
let cards = $state.raw<Card[]>([]);
let filters = $state(parseBitFilters(""));
const tags = $derived(bitTags(cards, filters.tagSort));
const missingTags = $derived(filters.tags.filter(name => !tags.some(tag => tag.name === name)));
const matches = $derived(filterBits(cards, filters));
const pages = $derived(Math.max(1, Math.ceil(matches.length / PAGE_SIZE)));
const current = $derived(Math.min(filters.page, pages));
const start = $derived((current - 1) * PAGE_SIZE);
const enabled = $derived(cards.some(card => card.id && card.target));
const canRank = $derived(enabled && cards.every(card => card.id && card.target));
// Tag display order doesn't change the query to the Worker.
const query = $derived(bitSearch({ ...filters, page: current, tagSort: "name" }));
let revision = $state(0);
let moved = $state(false);
let failure = $state<"unavailable" | "rateLimited" | "rankingFallback">();
let result = $state.raw<{ query: string; revision: number; page: Card[]; items: Map<string, ReactionItem> }>();
const loaded = $derived(result?.query === query ? result : undefined);
const visible = $derived(loaded?.page ?? matches.slice(start, start + PAGE_SIZE));
const bars = new Map<Card, ReturnType<typeof mount>>();

function prepareCard(element: HTMLElement, index: number): Card {
	// Keep the whole thread in static HTML for readers without JavaScript.
	const details = element.querySelector<HTMLDetailsElement>("details[data-thread][hidden]");
	if (details) {
		// Markdown emits the collected footnotes after all the parts.
		const parts = element.querySelectorAll(
			'.bit-body > [data-bit-part]:not([data-bit-part="1"]), .bit-body > [data-footnotes]',
		);
		details.append(...parts);
		details.hidden = false;
		if (details.querySelector(":target")) details.open = true;
	}
	return {
		element,
		id: element.dataset.bitId ?? "",
		target: element.querySelector<HTMLElement>("footer [data-bit-reactions]"),
		tags: JSON.parse(element.dataset.tags ?? "[]"),
		published: Date.parse(element.querySelector("time")?.dateTime ?? ""),
		pinned: element.hasAttribute("data-pinned"),
		dateOrder: Number(element.dataset.dateOrder ?? index),
	};
}

function revealAnchor(event: MouseEvent) {
	// Open before Swup tries to scroll to a heading or footnote inside a
	// collapsed part. A modified click opens a separate page instead.
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	if (!(event.target instanceof Element)) return;
	const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]');
	if (!link?.hash) return;
	let id: string;
	try {
		id = decodeURIComponent(link.hash.slice(1));
	} catch {
		return;
	}
	const details = document.getElementById(id)?.closest<HTMLDetailsElement>("details[data-thread]");
	if (details && list.contains(details)) details.open = true;
}

onMount(() => {
	// The slot holds static Astro Markdown. Read only the fields needed to
	// filter it, without sending a second copy of each manuscript to Svelte.
	cards = Array.from(list.querySelectorAll<HTMLElement>("article[data-bit]"), prepareCard);
	filters = parseBitFilters(location.search);
	if (filters.sort === "popular" && !canRank) update({ sort: "newest", page: current });
	const root = list;
	root.addEventListener("click", revealAnchor, true);
	return () => {
		root.removeEventListener("click", revealAnchor, true);
		for (const bar of bars.values()) void unmount(bar);
	};
});

$effect(() => {
	for (const card of cards) card.element.hidden = !visible.includes(card);
	// Keep the reading and tab order in sync with the displayed order.
	const focus = document.activeElement;
	for (let i = 1; i < visible.length; i++) {
		const previous = visible[i - 1].element;
		const next = visible[i].element;
		if (previous.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_PRECEDING) {
			previous.after(next);
		}
	}
	if (focus instanceof HTMLElement && list.contains(focus) && document.activeElement === document.body) {
		focus.focus({ preventScroll: true });
	}
});

function unavailable(error: unknown) {
	if (!list.isConnected) return;
	result = undefined;
	if (filters.sort === "popular") {
		failure = "rankingFallback";
		update({ sort: "newest", page: current });
	} else {
		failure = error instanceof ReactionError && error.status === 429 ? "rateLimited" : "unavailable";
	}
}

async function load(key: string, version: number, candidates: Card[], signal: AbortSignal) {
	const options = parseBitFilters(key);
	const offset = (options.page - 1) * PAGE_SIZE;
	let page = candidates.slice(offset, offset + PAGE_SIZE);
	if (options.sort === "popular" && candidates.length) {
		const ranking = await getRanking(options, signal);
		// A page left open across a deployment can have an older catalog.
		// Never display unrelated cards or silently drop a ranked result.
		if (ranking.total !== candidates.length) throw new Error("Stale Bits catalog");
		const byId = new Map(candidates.map(card => [card.id, card]));
		page = ranking.items.map(({ id }) => {
			const card = byId.get(id);
			if (!card) throw new Error("Unknown Bit in ranking");
			return card;
		});
	}
	const ids = page.filter(card => card.id && card.target).map(card => card.id);
	const items = await getReactions("bits", ids, signal);
	if (signal.aborted || !list.isConnected) return;
	// Re-ranking can move the focused thread to a different page. Restore
	// focus before hiding its article and unmounting the reaction buttons.
	const active = document.activeElement?.closest("article[data-bit]");
	if (active && list.contains(active) && !page.some(card => card.element === active)) {
		sortSelect?.focus();
		moved = true;
	}
	result = { query: key, revision: version, page, items: new Map(items.map(item => [item.id, item])) };
}

$effect(() => {
	if (!enabled || failure) return;
	const key = query;
	const controller = new AbortController();
	// The key already tracks the sort, tags, matching mode and page.
	void load(key, revision, untrack(() => matches), controller.signal).catch(error => {
		if (!controller.signal.aborted) unavailable(error);
	});
	return () => controller.abort();
});

function changed(item: ReactionItem) {
	if (!loaded?.items.has(item.id)) return;
	moved = false;
	result = { ...loaded, items: new Map(loaded.items).set(item.id, item) };
	// Pause writes until the new ranking and its counts agree on the page.
	if (filters.sort === "popular") revision++;
}

$effect(() => {
	// Astro owns the Markdown. Mount Svelte only into the visible footers,
	// keeping the same buttons and keyboard focus when a count changes.
	for (const [card, bar] of bars) {
		if (!loaded?.items.has(card.id)) {
			void unmount(bar);
			bars.delete(card);
		}
	}
	if (!loaded) return;
	for (const card of loaded.page) {
		const { id, target, element } = card;
		if (!target || !loaded.items.has(id) || bars.has(card)) continue;
		const title = element.querySelector("header h2")?.textContent?.trim() ?? "";
		const bar = mount(ReactionBar, {
			target,
			props: {
				collection: "bits", locale, icons, id, title, changed, unavailable,
				get batch() { return loaded?.items.get(id); },
				get refreshing() { return loaded?.revision !== revision; },
			},
		});
		bars.set(card, bar);
	}
});

function update(changes: Partial<BitFilters>) {
	moved = false;
	if (changes.sort === "oldest" && failure === "rankingFallback") failure = "unavailable";
	filters = { ...filters, page: 1, ...changes };
	const search = bitSearch(filters);
	const url = location.pathname + search;
	// Swup keeps the visit URL in the current history record. Returning
	// from a detail page should restore the filters, including after reload.
	history.replaceState({ ...history.state, url }, "", url);
	if (window.swup?.location) window.swup.location.search = search;
	document.dispatchEvent(new Event("bits:filter"));
}

function toggle(tag: string) {
	const selected = filters.tags;
	const tags = selected.includes(tag)
		? selected.filter((name) => name !== tag)
		: [...selected, tag];
	update({ tags });
}

function clear() {
	update({ tags: [], match: "any" });
}

function pageLink(page: number) {
	if (page < 1 || page > pages) return undefined;
	return location.pathname + bitSearch({ ...filters, page });
}
</script>

<header class="card-base mb-4 px-5 py-5 sm:px-8 sm:py-6" data-pagefind-ignore>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-xl font-bold text-90 sm:text-3xl">{text.title}</h1>
		{#if cards.length}
			<div class="flex max-w-full flex-wrap items-center gap-3">
				<span role="status" class="text-sm tabular-nums text-75">{text.results(matches.length)}</span>
				<select bind:this={sortSelect} aria-label={text.sort} value={filters.sort}
					onchange={(e) => update({ sort: e.currentTarget.value as BitFilters["sort"] })}>
					<option value="newest">{text.newest}</option>
					<option value="oldest">{text.oldest}</option>
					{#if canRank}
						<option value="popular" disabled={!!failure}>{text.popular}</option>
					{/if}
				</select>
			</div>
		{/if}
	</div>
	{#if cards.length && (tags.length || filters.tags.length)}
		<div class="mt-4 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--line-divider)] pt-4">
			<fieldset aria-label={text.filter} class="flex min-w-0 flex-1 flex-wrap gap-2 basis-72">
				<button type="button" class="btn-regular tag" aria-pressed={!filters.tags.length} onclick={clear}>{text.allTags}</button>
				{#each tags as tag, i (tag.name)}
					<button type="button" class="btn-regular tag" aria-pressed={filters.tags.includes(tag.name)}
						aria-describedby={`bit-tag-count-${i}`} onclick={() => toggle(tag.name)}>
						<span>{tag.name}</span><span class="text-xs tabular-nums" aria-hidden="true">{tag.count}</span>
						<span hidden id={`bit-tag-count-${i}`}>{text.results(tag.count)}</span>
					</button>
				{/each}
				{#each missingTags as name (name)}
					<button type="button" class="btn-regular tag" aria-pressed="true" onclick={() => toggle(name)}>{name}</button>
				{/each}
			</fieldset>
			<div class="flex flex-wrap items-center gap-2">
				{#if filters.tags.length > 1}
					<select aria-label={text.match} value={filters.match}
						onchange={(e) => update({ match: e.currentTarget.value === "all" ? "all" : "any" })}>
						<option value="any">{text.any}</option>
						<option value="all">{text.all}</option>
					</select>
				{/if}
				{#if tags.length > 1}
					<select aria-label={text.tagSort} value={filters.tagSort}
						onchange={(e) => update({ tagSort: e.currentTarget.value === "count" ? "count" : "name", page: current })}>
						<option value="name">{text.name}</option>
						<option value="count">{text.count}</option>
					</select>
				{/if}
			</div>
		</div>
	{/if}
	<p class="sr-only" role="status">{moved ? text.rankChanged : ""}</p>
	{#if failure}
		<div class="mt-3 flex flex-wrap items-center gap-2 text-sm text-75">
			<p role="status">{failure === "rankingFallback" ? text.rankingFallback : reactions[failure]}</p>
			<button type="button" class="btn-regular min-h-[44px] rounded-lg px-3 font-medium" onclick={() => { failure = undefined; }}>
				{reactions.retry}
			</button>
		</div>
	{:else if filters.sort === "popular" && !loaded && matches.length}
		<p class="mt-3 text-sm text-75" role="status">{text.ranking}</p>
	{/if}
</header>

{#if cards.length && !matches.length}
	<div class="card-base mb-4 flex flex-col items-center gap-4 px-5 py-10 text-center">
		<p class="font-medium text-75">{text.noMatch}</p>
		<button type="button" class="btn-regular min-h-11 rounded-lg px-4" onclick={clear}>{text.reset}</button>
	</div>
{/if}
<div bind:this={list} class="bit-list flex flex-col gap-4">
	{@render children()}
</div>

{#if pages > 1}
	<nav class="mt-4 flex items-center justify-center gap-3" aria-label={text.pages}>
		<a class="btn-card h-11 rounded-lg px-3 text-sm font-medium text-[var(--primary-text)]"
			href={pageLink(current - 1)} aria-disabled={current === 1}>{text.previous}</a>
		<span class="card-base px-4 py-3 text-sm font-bold tabular-nums text-75">{current} / {pages}</span>
		<a class="btn-card h-11 rounded-lg px-3 text-sm font-medium text-[var(--primary-text)]"
			href={pageLink(current + 1)} aria-disabled={current === pages}>{text.next}</a>
	</nav>
{/if}

<style>
	select, .tag {
		min-height: 2.25rem;
		border-radius: 0.5rem;
		padding-inline: 0.75rem;
		font-size: 0.875rem;
		font-weight: 500;
	}
	select {
		color: var(--btn-content);
		background-color: var(--btn-regular-bg);
		cursor: pointer;
	}
	.tag {
		gap: 0.4rem;
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.tag[aria-pressed="true"] {
		background: var(--primary-text);
		color: var(--card-bg);
		font-weight: 700;
	}
	.tag[aria-pressed="true"]::before {
		content: "";
		width: 0.4rem;
		height: 0.4rem;
		flex-shrink: 0;
		border-radius: 50%;
		background: currentColor;
	}
	a[aria-disabled="true"] {
		opacity: 0.4;
		pointer-events: none;
	}
	:where(button, select, a):focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 2px;
	}
</style>
