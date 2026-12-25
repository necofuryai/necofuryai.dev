<script lang="ts">
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import { bitText } from "../../i18n/bits";
import type { Locale } from "../../i18n/translation";
import type { shareIcons } from "../../utils/bit-share-icons";
import { shareLinks } from "../../utils/share";

const { locale, icons }: { locale: Locale; icons: typeof shareIcons } = $props();
const text = $derived(bitText[locale]);
let dialog: HTMLDialogElement;
let input: HTMLInputElement;
let selected = $state<{ title: string; url: string }>();
let notice = $state<"copied" | "copyError" | "shareError">();
let canShare = $state(false);
const services = $derived([
	["x", "X"],
	["bluesky", "Bluesky"],
	["line", "LINE"],
	["hatena", text.hatena],
] as const);
const links = $derived(selected ? shareLinks(selected.title, selected.url) : undefined);

onMount(() => {
	// Each page owns a single dialog, including after a Swup visit. Sorting
	// reorders the existing card nodes without changing their share targets.
	const main = dialog.closest("main");
	if (!main || !dialog.showModal) return;
	const controller = new AbortController();
	for (const button of main.querySelectorAll<HTMLButtonElement>("button[data-share-url]")) {
		const { shareTitle: title, shareUrl: url } = button.dataset;
		if (!title || !url) continue;
		button.hidden = false;
		button.addEventListener("click", () => {
			selected = { title, url };
			notice = undefined;
			canShare = typeof navigator.share === "function" &&
				(!navigator.canShare || navigator.canShare({ title, url }));
			dialog.showModal();
		}, { signal: controller.signal });
	}
	return () => controller.abort();
});

async function copy() {
	const item = selected;
	if (!item) return;
	try {
		await navigator.clipboard.writeText(item.url);
		if (selected === item) notice = "copied";
	} catch {
		if (selected !== item || !input?.isConnected || !dialog?.open) return;
		notice = "copyError";
		input.focus();
		input.select();
	}
}

async function share() {
	const item = selected;
	if (!item) return;
	notice = undefined;
	try {
		await navigator.share({ title: item.title, url: item.url });
		if (selected === item) dialog.close();
	} catch (error) {
		if (selected !== item || (error instanceof Error && error.name === "AbortError")) return;
		notice = "shareError";
	}
}
</script>

<dialog bind:this={dialog} aria-labelledby="bit-share-heading" closedby="any"
	onclose={() => { if (!dialog.open) selected = undefined; }}
	class="float-panel m-auto text-90" data-pagefind-ignore>
	<div class="flex items-center justify-between gap-3">
		<h2 id="bit-share-heading" class="text-lg font-bold">{text.shareTitle}</h2>
		<button type="button" class="btn-plain size-11 rounded-xl" aria-label={text.shareClose} onclick={() => dialog.close()}>
			<Icon icon={icons.close} class="text-2xl" aria-hidden="true" />
		</button>
	</div>
	{#if selected && links}
		<p class="mb-5 line-clamp-2 text-sm text-75 [overflow-wrap:anywhere]">{selected.title}</p>
		<div class="grid grid-cols-2 gap-2">
			{#each services as [service, label] (service)}
				<a href={links[service]} target="_blank" rel="noopener noreferrer" data-no-swup
					class="btn-regular flex-col gap-2 rounded-xl px-1 py-4 text-center text-sm font-medium">
					<Icon icon={icons[service]} class="text-2xl" aria-hidden="true" />
					{label}
				</a>
			{/each}
		</div>
		<div class="mt-5 flex items-center gap-2">
			<input bind:this={input} value={selected.url} type="url" readonly aria-label={text.shareUrl}
				class="h-11 min-w-0 flex-1 rounded-lg bg-[var(--page-bg)] px-3 text-base text-75 sm:text-sm"
				onfocus={() => input.select()} />
			<button type="button" class="btn-regular h-11 gap-2 rounded-lg px-3 text-sm font-medium" onclick={copy}>
				<Icon icon={notice === "copied" ? icons.done : icons.copy} class="text-lg" aria-hidden="true" />
				{text.copy}
			</button>
		</div>
		{#if canShare}
			<button type="button" class="btn-plain mt-2 h-11 w-full gap-2 rounded-lg text-sm font-medium" onclick={share}>
				<Icon icon={icons.share} class="text-lg" aria-hidden="true" />
				{text.nativeShare}
			</button>
		{/if}
	{/if}
	<p role="status" class="mt-2 text-center text-sm text-[var(--primary-text)] empty:mt-0">{notice ? text[notice] : ""}</p>
</dialog>

<style>
	dialog {
		/* The shared float panel normally sits below the navbar. */
		inset: 0;
		width: min(25rem, calc(100vw - 2rem));
		max-height: calc(100dvh - 2rem);
		overflow: auto;
		padding: 1rem 1.25rem 1.25rem;
		overscroll-behavior: contain;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	:where(a, button, input):focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 2px;
	}
</style>
