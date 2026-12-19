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

<figure class="not-prose" lang={locale} aria-label={title}>
	<header>
		<strong>{title}</strong>
		<button type="button" aria-disabled={pristine} onclick={() => { if (!pristine) onreset(); }}>
			{frameText[locale].reset}
		</button>
	</header>
	<p>{hint}</p>
	{@render children()}
	<span class="sr-only" role="status" aria-live="polite" aria-atomic="true">{status}</span>
	<figcaption>{caption}</figcaption>
</figure>

<style>
	figure {
		container-type: inline-size;
		--ink: light-dark(#192334, #eef3fc);
		--muted: light-dark(#526075, #b4c1d1);
		--panel: color-mix(in oklab, var(--page-bg) 63%, var(--card-bg));
		--edge: color-mix(in oklab, var(--ink) 15%, transparent);
		color-scheme: light;
		background: var(--card-bg);
		color: var(--ink);
		margin: 0;
		border: 1px solid var(--edge);
		border-radius: 1.15rem;
		padding: clamp(0.85rem, 3.5%, 1.5rem);
		font-size: 1rem;
		line-height: 1.5;
		letter-spacing: normal;
		font-variant-numeric: tabular-nums;
	}

	:global(.dark) figure {
		color-scheme: dark;
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	p {
		color: var(--muted);
		font-size: 0.92rem;
		margin: 0.35rem 0 1.1rem;
	}

	strong {
		color: inherit;
		font-size: 1.15rem;
		line-height: 1.35;
		text-wrap: balance;
	}

	button {
		flex: none;
		min-height: 2.3rem;
		font-size: 0.86rem;
		font-weight: 600;
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--edge);
		border-radius: 0.6rem;
		color: var(--primary-text);
	}
	button[aria-disabled="true"] {
		color: var(--muted);
		cursor: default;
	}
	button:focus-visible {
		outline: 2px solid var(--primary-text);
		outline-offset: 3px;
	}
	button:hover:not([aria-disabled="true"]) {
		background: var(--btn-regular-bg);
	}
	figcaption {
		margin: 0.85rem 0 0;
		font-size: max(0.8rem, 12px);
		color: var(--muted);
	}
	@container (max-width: 24rem) {
		strong { font-size: 1.04rem; }
		button { padding-inline: 0.5rem; }
	}
	@media (pointer: coarse) {
		button { min-height: 44px; }
	}
</style>
