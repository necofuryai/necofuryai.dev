<script lang="ts">
import Icon from "@iconify/svelte";
import { onMount, tick } from "svelte";
import { REACTIONS, type Reaction, type ReactionCollection } from "../../constants/reactions";
import { reactionText } from "../../i18n/reactions";
import type { Locale } from "../../i18n/translation";
import { getReactions, ReactionError, type ReactionItem, setReaction } from "../../utils/reactions/client";
import type { reactionIcons } from "../../utils/reactions/icons";
import ReactionPicker from "./ReactionPicker.svelte";

const { collection, locale, icons, id, title, batch, refreshing = false, changed, unavailable }: {
	collection: ReactionCollection;
	locale: Locale;
	icons: typeof reactionIcons;
	id: string;
	title: string;
	batch?: ReactionItem;
	refreshing?: boolean;
	changed?: (item: ReactionItem) => void;
	unavailable?: (error: unknown) => void;
} = $props();

const codes = Object.keys(REACTIONS) as Reaction[];
const text = $derived(reactionText[locale]);
const lifetime = new AbortController();
let detail = $state.raw<ReactionItem>();
const item = $derived(batch ?? detail);
let busy = $state(false);
const pending = $derived(busy || refreshing);
let picking = $state(false);
let picker = $state<ReturnType<typeof ReactionPicker> | null>(null);
let failed = $state(false);
let notice = $state("");
let feedback = $state("");
let trigger = $state<HTMLButtonElement | null>(null);

onMount(() => {
	// The Bits list supplies a batch. Detail pages load their own reactions.
	if (!changed) void reload();
	return () => lifetime.abort();
});

function fail(error: unknown) {
	if (unavailable) {
		unavailable(error);
		return;
	}
	detail = undefined;
	failed = true;
	notice = error instanceof ReactionError && error.status === 429 ? text.rateLimited : text.unavailable;
}

function apply(result: ReactionItem) {
	if (changed) changed(result);
	else detail = result;
}

function openPicker() {
	if (pending) return;
	// Focus can return to the trigger before the previous close event.
	if (picker) picker.open();
	else picking = true;
}

async function reload(recover = false) {
	failed = false;
	notice = "";
	try {
		const [result] = await getReactions(collection, [id], lifetime.signal);
		if (lifetime.signal.aborted) return;
		apply(result);
		if (recover) notice = text.refreshed;
	} catch (error) {
		if (!lifetime.signal.aborted) fail(error);
	}
}

async function toggle(code: Reaction, source?: HTMLButtonElement) {
	if (pending || !item) return;
	const add = !item.mine.includes(code);
	busy = true;
	notice = "";
	feedback = "";
	try {
		const result = await setReaction(collection, id, code, add);
		if (lifetime.signal.aborted) return;
		apply(result);
		feedback = (add ? text.added : text.removed)(text.emoji[code]);
		// Removing the last vote removes the chip. Keep keyboard focus in
		// this thread, without stealing it from a reader who moved on.
		if (source && source === document.activeElement && !result.counts[code]) {
			await tick();
			trigger?.focus({ preventScroll: true });
		}
	} catch (error) {
		if (lifetime.signal.aborted) return;
		if (error instanceof ReactionError) {
			if (error.status === 428) notice = text.cookiesRequired;
			else if (error.status === 429) notice = text.rateLimited;
			else fail(error);
		} else {
			// A dropped response can follow a committed write. Read back the
			// state instead of repeating an action with an unknown outcome.
			await reload(true);
		}
	} finally {
		busy = false;
	}
}
</script>

{#if item}
	<fieldset aria-label={text.reactions} aria-busy={pending} class="flex min-w-0 flex-wrap items-center gap-1.5">
		{#each codes as code (code)}
			{#if item.counts[code] > 0}
				<button type="button" class="btn-regular chip gap-1.5 rounded-full px-3 text-sm font-medium tabular-nums"
					aria-pressed={item.mine.includes(code)} aria-disabled={pending}
					aria-label={text.reactionCount(text.emoji[code], item.counts[code])}
					title={text.emoji[code]} onclick={(event) => toggle(code, event.currentTarget)}>
					<span class="text-lg" aria-hidden="true">{REACTIONS[code]}</span>
					{item.counts[code]}
					{#if item.mine.includes(code)}
						<Icon icon={icons.done} class="text-base" aria-hidden="true" />
					{/if}
				</button>
			{/if}
		{/each}
		<button type="button" bind:this={trigger} class="btn-plain gap-1.5 rounded-full px-2 text-sm font-medium"
			aria-haspopup="dialog" aria-label={text.reactTo(title)} title={text.react}
			aria-disabled={pending} onclick={openPicker}>
			<Icon icon={icons.add} class="text-[1.375rem]" aria-hidden="true" />
			{#if !codes.some((code) => item?.counts[code])}
				{text.react}
			{/if}
		</button>
	</fieldset>
	{#if picking}
		<ReactionPicker bind:this={picker} {locale} {icons} {title} mine={item.mine} choose={toggle}
			dismiss={() => { picking = false; }} />
	{/if}
{/if}
<p role="status" class={notice ? "text-sm text-75" : "sr-only"}>{notice || feedback}</p>
{#if failed}
	<button type="button" class="btn-regular rounded-lg px-3 text-sm font-medium" onclick={() => reload()}>
		{text.retry}
	</button>
{/if}

<style>
	button {
		min-height: 44px;
		min-width: 44px;
	}
	.chip[aria-pressed="true"] {
		color: var(--card-bg);
		background: var(--primary-text);
	}
	button[aria-disabled="true"] {
		cursor: progress;
		opacity: 0.65;
	}
	button:focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 2px;
	}
</style>
