<script lang="ts">
import type { Snippet } from "svelte";
import { frameText } from "../../i18n/diagrams";
import type { Locale } from "../../i18n/translation";

let { title, locale, hint, status, caption, pristine, onreset, children }: {
	title: string;
	locale: Locale;
	hint: string;
	status: string;
	caption: string;
	pristine: boolean;
	onreset: () => void;
	children: Snippet;
} = $props();
</script>

<figure
	class="not-prose card-base text-90 m-0 border border-[var(--line-color)] text-base tracking-normal tabular-nums"
	lang={locale}
	aria-label={title}
>
	<header class="flex items-center justify-between gap-2">
		<strong class="text-lg leading-snug text-balance">{title}</strong>
		<button
			type="button"
			class={[
				"btn-regular min-h-10 shrink-0 rounded-lg border border-transparent px-3 py-1 text-sm font-semibold",
				{ "text-75": pristine },
			]}
			aria-disabled={pristine}
			onclick={() => { if (!pristine) onreset(); }}
		>
			{frameText[locale].reset}
		</button>
	</header>
	<p class="text-75 mt-1.5 mb-4 text-sm">{hint}</p>
	{@render children()}
	<span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{status}</span>
	<figcaption class="text-75 mt-3 text-[length:max(0.8rem,12px)]">{caption}</figcaption>
</figure>

<style>
	figure {
		container-type: inline-size;
		color-scheme: light;
		padding: clamp(0.85rem, 3.5%, 1.5rem);
	}

	:global(.dark) figure {
		color-scheme: dark;
	}

	button[aria-disabled="true"] {
		background: transparent;
		border: 1px dashed var(--meta-divider);
		cursor: default;
	}
	button:focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 3px;
	}
	@container (max-width: 24rem) {
		strong { font-size: 1rem; }
		button { padding-inline: 0.5rem; }
	}
	@media (pointer: coarse) {
		button { min-height: 44px; }
	}
</style>
