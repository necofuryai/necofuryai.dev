<script lang="ts">
import { onMount, type Snippet } from "svelte";
import { PAGE_SIZE } from "../../constants/constants";
import { bitText } from "../../i18n/bits";
import type { Locale } from "../../i18n/translation";
import {
	type BitFilters,
	bitSearch,
	bitTags,
	filterBits,
	parseBitFilters,
} from "../../utils/bit-filters";

type Card = { element: HTMLElement; tags: string[]; published: number };

const { locale, children }: { locale: Locale; children: Snippet } = $props();
const text = $derived(bitText[locale]);
let list: HTMLDivElement;
let cards = $state.raw<Card[]>([]);
let filters = $state(parseBitFilters(""));
const tags = $derived(bitTags(cards, filters.tagSort));
const missingTags = $derived(filters.tags.filter(name => !tags.some(tag => tag.name === name)));
const matches = $derived(filterBits(cards, filters));
const pages = $derived(Math.max(1, Math.ceil(matches.length / PAGE_SIZE)));
const current = $derived(Math.min(filters.page, pages));
const start = $derived((current - 1) * PAGE_SIZE);

function prepareCard(element: HTMLElement): Card {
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
		tags: JSON.parse(element.dataset.tags ?? "[]"),
		published: Date.parse(element.querySelector("time")?.dateTime ?? ""),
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
	const root = list;
	root.addEventListener("click", revealAnchor, true);
	return () => root.removeEventListener("click", revealAnchor, true);
});

$effect(() => {
	const visible = matches.slice(start, start + PAGE_SIZE);
	for (const card of cards) card.element.hidden = !visible.includes(card);
	// Keep the reading and tab order in sync with the displayed order.
	for (let i = 1; i < visible.length; i++) {
		const previous = visible[i - 1].element;
		const next = visible[i].element;
		if (previous.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_PRECEDING) {
			previous.after(next);
		}
	}
});

function update(changes: Partial<BitFilters>) {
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
			<div class="flex items-center gap-3">
				<span role="status" class="text-sm tabular-nums text-75">{text.results(matches.length)}</span>
				<select aria-label={text.sort} value={filters.sort}
					onchange={(e) => update({ sort: e.currentTarget.value === "oldest" ? "oldest" : "newest" })}>
					<option value="newest">{text.newest}</option>
					<option value="oldest">{text.oldest}</option>
				</select>
			</div>
		{/if}
	</div>
	{#if cards.length && (tags.length || filters.tags.length)}
		<div class="mt-4 flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--line-divider)] pt-4">
			<fieldset aria-label={text.filter} class="flex min-w-0 flex-1 flex-wrap gap-2 basis-72">
				<button type="button" class="btn-regular tag" aria-pressed={!filters.tags.length} onclick={clear}>{text.allTags}</button>
				{#each tags as tag (tag.name)}
					<button type="button" class="btn-regular tag" aria-pressed={filters.tags.includes(tag.name)}
						aria-description={text.results(tag.count)} onclick={() => toggle(tag.name)}>
						<span>{tag.name}</span><span class="text-xs tabular-nums" aria-hidden="true">{tag.count}</span>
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
