<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import Icon, { type IconifyIcon } from "@iconify/svelte";
import { url } from "@utils/url-utils.ts";
import { onMount } from "svelte";
import type { SearchResult } from "@/global";

// Icon data resolved at build time in Navbar.astro, so that @iconify/svelte
// renders it without fetching from the Iconify API
let { icons, locale }: { locale: Locale; icons: { search: IconifyIcon; chevronRight: IconifyIcon } } =
	$props();

const messages = {
	ja: {
		empty: "日本語の検索結果は0件です。",
		error: "検索できませんでした。ページを再読み込みしてください。",
	},
	en: {
		empty: "No results in English.",
		error: "Search is unavailable. Please reload the page.",
	},
};

const SEARCH_DELAY_MS = 300;

// Keep the query and its results together across desktop/mobile resizes.
let keyword = $state("");
let result = $state<SearchResult[]>([]);
let notice = $state<"empty" | "error" | null>(null);
let composingInput: HTMLInputElement | null = null;
let searchTimer: number | undefined;
let waitingForPagefind: (() => void) | null = null;
let latestSearchRequest = 0;

const fakeResult: SearchResult[] = [
	{
		url: url("/"),
		meta: {
			title: "This Is a Fake Search Result",
		},
		excerpt:
			"Because the search cannot work in the <mark>dev</mark> environment.",
	},
	{
		url: url("/"),
		meta: {
			title: "If You Want to Test the Search",
		},
		excerpt: "Try running <mark>npm build && npm preview</mark> instead.",
	},
];

const togglePanel = () => {
	const panel = document.getElementById("search-panel");
	panel?.classList.toggle("float-panel-closed");
};

function showDesktopResults(input: HTMLInputElement, show: boolean) {
	// The mobile input lives in the panel itself. Only its switch opens it.
	if (input.id !== "site-search-desktop") return;
	if (show && document.activeElement !== input) return;
	document.getElementById("search-panel")
		?.classList.toggle("float-panel-closed", !show);
}

function cancelPendingSearch() {
	// Invalidate in-flight results as soon as editing starts, before the debounce.
	latestSearchRequest++;
	window.clearTimeout(searchTimer);
	waitingForPagefind = null;
}

function handleSearchInput(event: Event & { currentTarget: HTMLInputElement }) {
	const input = event.currentTarget;
	cancelPendingSearch();
	if (event.type === "compositionstart") composingInput = input;
	if (event.type === "compositionend") {
		composingInput = null;
		// Some IMEs don't fire another input event to update bind:value.
		keyword = input.value;
	}
	if (composingInput === input || (event instanceof InputEvent && event.isComposing)) return;

	const query = input.value.trim();
	if (!query) {
		notice = null;
		result = [];
		showDesktopResults(input, false);
		return;
	}
	// Don't leave an empty desktop panel while replacing a status message.
	if (notice) {
		notice = null;
		showDesktopResults(input, false);
	}
	const run = () => void search(input, query);
	if (event.type === "focus") {
		run();
		return;
	}
	// A trailing input after compositionend replaces the same timer.
	searchTimer = window.setTimeout(run, SEARCH_DELAY_MS);
}

async function search(input: HTMLInputElement, query: string) {
	const requestId = latestSearchRequest;
	waitingForPagefind = null;
	const pagefind = window.pagefind;
	if (import.meta.env.DEV) {
		result = fakeResult;
	} else if (pagefind === undefined) {
		// Retry only the most recent query when the loader finishes.
		waitingForPagefind = () => void search(input, query);
		return;
	} else if (pagefind === null) {
		result = [];
		notice = "error";
	} else {
		try {
			const response = await pagefind.search(query, {
				filters: { language: locale },
			});
			if (requestId !== latestSearchRequest) return;
			const matches = await Promise.all(response.results.map((item) => item.data()));
			if (requestId !== latestSearchRequest) return;
			result = matches;
			if (matches.length === 0) notice = "empty";
		} catch (error) {
			if (requestId !== latestSearchRequest) return;
			console.error("Search error:", error);
			result = [];
			notice = "error";
		}
	}
	showDesktopResults(input, true);
}

onMount(() => {
	// Swup keeps the navbar. Never reopen a panel for the previous page.
	const controller = new AbortController();
	const { signal } = controller;
	document.addEventListener("swup:visit:start", () => {
		composingInput = null;
		cancelPendingSearch();
	}, { signal });

	const resumeSearch = () => waitingForPagefind?.();
	document.addEventListener("pagefindready", resumeSearch, { signal });
	document.addEventListener("pagefindloaderror", resumeSearch, { signal });
	return () => {
		cancelPendingSearch();
		controller.abort();
	};
});
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="search-field hidden lg:flex transition-colors items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon={icons.search} class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/60 dark:text-white/65"></Icon>
    <label class="sr-only" for="site-search-desktop">{i18n(I18nKey.search, locale)}</label>
    <input id="site-search-desktop" type="search" placeholder="{i18n(I18nKey.search, locale)}" bind:value={keyword}
           oncompositionstart={handleSearchInput} oncompositionend={handleSearchInput}
           oninput={handleSearchInput} onfocus={handleSearchInput}
           class="h-full w-48 xl:w-60 pl-10 pr-3 text-sm text-75 bg-transparent outline-0"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button type="button" onclick={togglePanel} aria-label={locale === "ja" ? "検索パネル" : "Search Panel"} id="search-switch"
        class="btn-plain scale-animation lg:hidden! rounded-lg w-11 h-11 active:scale-90">
    <Icon icon={icons.search} class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute transition-all md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="search-field flex relative lg:hidden transition-colors items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon={icons.search} class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/60 dark:text-white/65"></Icon>
        <label class="sr-only" for="site-search-mobile">{i18n(I18nKey.search, locale)}</label>
        <input id="site-search-mobile" type="search" placeholder="{i18n(I18nKey.search, locale)}" bind:value={keyword}
               oncompositionstart={handleSearchInput} oncompositionend={handleSearchInput}
               oninput={handleSearchInput}
               class="h-full w-full min-w-0 pl-10 pr-3 text-[16px] text-75 bg-transparent outline-0"
        >
    </div>

    <div role="status" aria-atomic="true">
        {#if notice}
            <p class="px-3 py-3 text-sm leading-6 text-75">{messages[locale][notice]}</p>
        {/if}
    </div>

    <!-- search results -->
    {#each result as item}
        <a href={item.url}
           class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
       rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
            <div class="transition text-90 inline-flex font-bold group-hover:text-[var(--primary-text)]">
                {item.meta.title}<Icon icon={icons.chevronRight} class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary-text)]"></Icon>
            </div>
            <div class="transition text-sm text-75">
                {@html item.excerpt}
            </div>
        </a>
    {/each}
</div>

<style>
  .search-field:focus-within {
    outline: 2px solid var(--primary-text);
    outline-offset: 2px;
  }
  /* Keep the browser's clear button visible on dark surfaces. */
  :global(.dark) .search-field input {
    color-scheme: dark;
  }
  .search-field input::placeholder {
    color: currentColor;
    opacity: 0.85;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
</style>
