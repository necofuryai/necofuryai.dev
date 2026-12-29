import { test as base, type Page } from "@playwright/test";
import { PAGE_SIZE } from "../../src/constants/constants";
import type { Reaction } from "../../src/constants/reactions";
import type { ReactionItem } from "../../src/utils/bits/bit-reactions";
import { SITE_ORIGIN } from "./routes";

export const test = base.extend({
	page: async ({ page }, use) => {
		await page.route("**/*", (route) => {
			const { hostname } = new URL(route.request().url());
			if (hostname !== "127.0.0.1" && hostname !== "localhost")
				return route.abort();
			return route.continue();
		});
		try {
			await use(page);
		} finally {
			// Let any pending route.fetch() finish before the context closes.
			await page.unrouteAll({ behavior: "wait" });
		}
	},
});

export function bitId(index: number): string {
	return `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`;
}

export function reactionItem(
	index: number,
	counts: Partial<Record<Reaction, number>> = {},
	mine: Reaction[] = [],
): ReactionItem {
	return {
		id: bitId(index),
		counts: {
			thumbs_up: 0,
			thumbs_down: 0,
			heart: 0,
			tada: 0,
			eyes: 0,
			bulb: 0,
			rocket: 0,
			...counts,
		},
		mine,
	};
}

export async function mockUrlCopy(page: Page) {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "share", { value: undefined });
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (url: string) => {
					document.documentElement.dataset.copied = url;
				},
			},
		});
	});
}

// Keep the real filter, sharing and reaction controls. Only replace the
// manuscripts in the static slot so the suite also works on an empty blog.
export async function sampleList(
	page: Page,
	{
		reactions = false,
		pinned = [],
	}: { reactions?: boolean; pinned?: number[] } = {},
) {
	await page.route(
		(url) =>
			(url.hostname === "127.0.0.1" || url.hostname === "localhost") &&
			(url.pathname === "/bits/" || url.pathname === "/en/bits/"),
		async (route) => {
			const { pathname } = new URL(route.request().url());
			const cards = Array.from({ length: PAGE_SIZE + 1 }, (_, index) => {
				const tags =
					[["Go", "AWS"], ["AWS"], ["C++", "Go"], ["日本語 & #1"]][index] ?? [];
				const date = new Date(Date.UTC(2026, 11, 20 - index)).toISOString();
				return `<article class="card-base relative px-5 py-6 sm:px-9 sm:py-7"
					data-bit="b${index}" data-bit-id="${bitId(index)}" data-tags='${JSON.stringify(tags)}'${pinned.includes(index) ? " data-pinned" : ""}>
					<header><time datetime="${date}">${date.slice(0, 10)}</time>
					<h2><a href="${pathname}b${index}/">Bit ${index}</a></h2></header>
					<div class="bit-body"><div data-bit-part="1">First ${index} <a href="#note-${index}">脚注</a></div>
					<div data-bit-part="2">Next ${index}</div>
					<section data-footnotes id="note-${index}">Note ${index}</section>
					<details data-thread hidden><summary>続きを表示</summary></details></div>
					<footer class="mt-4 flex flex-wrap items-center gap-2">
						${reactions ? '<div data-bit-reactions class="min-w-0 max-w-full empty:hidden"></div>' : ""}
						<bit-share lang="${pathname.startsWith("/en/") ? "en" : "ja"}" class="ms-auto min-w-0 max-w-full text-end text-sm">
							<button type="button" hidden data-share-title="Bit ${index}" class="btn-plain min-h-[44px]"
								data-share-url="${SITE_ORIGIN}/bits/b${index}/"><span aria-live="polite"></span></button>
							<p aria-live="polite"></p>
							<input hidden readonly type="url" class="w-full min-w-0" />
						</bit-share>
					</footer>
				</article>`;
			}).join("");
			const response = await route.fetch({ maxRedirects: 0 });
			const html = await response.text();
			const body = html.replace(
				/(class="bit-list [^"]*"[^>]*>[\s\S]*?<astro-slot>)[\s\S]*?(<\/astro-slot>)/,
				(_, start, end) => start + cards + end,
			);
			await route.fulfill({ response, body });
		},
	);
}
