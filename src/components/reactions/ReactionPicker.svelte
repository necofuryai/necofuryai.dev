<script lang="ts">
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import { REACTIONS, type Reaction } from "../../constants/reactions";
import { reactionText } from "../../i18n/reactions";
import type { Locale } from "../../i18n/translation";
import type { reactionIcons } from "../../utils/reactions/icons";

const { locale, icons, title, mine, choose, dismiss }: {
	locale: Locale;
	icons: typeof reactionIcons;
	title: string;
	mine: Reaction[];
	choose: (emoji: Reaction) => void;
	dismiss: () => void;
} = $props();

const text = $derived(reactionText[locale]);
const codes = Object.keys(REACTIONS) as Reaction[];
let dialog: HTMLDialogElement;
const choices: HTMLButtonElement[] = [];

export function open() {
	if (!dialog.open) dialog.showModal();
	choices[0].focus();
}

onMount(open);

function move(event: KeyboardEvent, index: number) {
	if (event.altKey || event.ctrlKey || event.metaKey) return;
	const last = choices.length - 1;
	let next: number;
	if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
	else if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
	else if (event.key === "Home") next = 0;
	else if (event.key === "End") next = last;
	else return;
	event.preventDefault();
	choices[next].focus();
}
</script>

<dialog bind:this={dialog} aria-label={text.react} closedby="any"
	onclose={() => { if (!dialog.open) dismiss(); }}
	class="float-panel m-auto text-90">
	<div class="flex items-center justify-between gap-2">
		<h2 class="text-lg font-bold">{text.react}</h2>
		<button type="button" class="btn-plain size-[44px] rounded-xl" aria-label={text.closePicker}
			onclick={() => dialog.close()}>
			<Icon icon={icons.close} class="text-2xl" aria-hidden="true" />
		</button>
	</div>
	<p class="mb-4 line-clamp-2 text-sm text-75 [overflow-wrap:anywhere]">{title}</p>
	<div class="flex flex-wrap justify-center gap-2">
		{#each codes as code, i (code)}
			<button type="button" class="btn-regular choice relative flex-col gap-1.5 rounded-xl font-medium"
				bind:this={choices[i]} aria-pressed={mine.includes(code)} onkeydown={(event) => move(event, i)}
				onclick={() => { dialog.close(); choose(code); }}>
				<span aria-hidden="true" class="text-2xl">{REACTIONS[code]}</span>
				{text.emoji[code]}
				{#if mine.includes(code)}
					<Icon icon={icons.done} class="absolute end-0.5 top-0.5 text-base" aria-hidden="true" />
				{/if}
			</button>
		{/each}
	</div>
</dialog>

<style>
	dialog {
		inset: 0;
		width: min(24rem, calc(100vw - 1.5rem));
		max-height: calc(100dvh - 1.5rem);
		overflow: auto;
		padding: 0.75rem 1rem 1.25rem;
		overscroll-behavior: contain;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.45);
	}
	.choice {
		font-size: 0.75rem;
		flex-basis: calc(25% - 0.375rem);
		min-width: 5em;
		min-height: 4.75rem;
	}
	.choice[aria-pressed="true"] {
		color: var(--card-bg);
		background: var(--primary-text);
	}
	button:focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 2px;
	}
</style>
