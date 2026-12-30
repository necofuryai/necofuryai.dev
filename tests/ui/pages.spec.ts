import { readdirSync, readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { openSourceContributions } from "../../src/data/open-source";
import type { PlaylistData } from "../../src/types/playlist";
import { getThreeYearReplay } from "../../src/utils/playlist-utils";
import {
	articlePath,
	cases,
	firstPost,
	hasPosts,
	hello,
	posts,
	postUrl,
	SITE_ORIGIN,
} from "./routes";

const firstTag = firstPost?.ja?.tags[0];
const archivePath = firstTag
	? `/archive/?tag=${encodeURIComponent(firstTag)}`
	: "/archive/";
// About stays searchable in both languages even without a translated post.
const markdownPath = hello ? articlePath : "/about/";
const searchQuery = hello ? "Hello" : "depatrol";
const AUTHOR = {
	"@type": "Person",
	"@id": `${SITE_ORIGIN}/about/#person`,
	name: "necofuryai",
	alternateName: "ねこふりゃい",
	url: `${SITE_ORIGIN}/about/`,
};

// Requests to the Iconify API in the current test. The Svelte islands get their
// icon data at build time (Navbar.astro), so a request here means an island
// went back to fetching an icon by name from the visitor's browser
let iconifyRequests: string[] = [];

test.beforeEach(async ({ page }) => {
	iconifyRequests = [];
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (
			url.hostname === "iconify.design" ||
			url.hostname.endsWith(".iconify.design")
		) {
			iconifyRequests.push(url.href);
		}
		const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
		const remoteHttp =
			(url.protocol === "http:" || url.protocol === "https:") && !local;
		await (remoteHttp ? route.abort() : route.continue());
	});
});

test.afterEach(() => {
	expect(iconifyRequests, "requests to the Iconify API").toEqual([]);
});

// macOS WebKit uses Option+Tab to include links and buttons in the Tab order.
function tabKey(page: Page) {
	return process.platform === "darwin" &&
		page.context().browser()?.browserType().name() === "webkit"
		? "Alt+Tab"
		: "Tab";
}

// Swup starts on idle after load. The navbar can be interactive before then.
async function waitForSwup(page: Page) {
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
}

// The URL and new content can be visible before Swup finishes moving focus.
async function followSwupLink(link: Locator) {
	const visit = await link.page().evaluateHandle(() => ({
		ended: new Promise<void>((resolve) =>
			document.addEventListener("swup:visit:end", () => resolve(), {
				once: true,
			}),
		),
	}));
	await link.click();
	await visit.evaluate(({ ended }) => ended);
	await visit.dispose();
}

// Swup preserves the root element. A document navigation clears the marker.
async function markDocument(page: Page) {
	await page.evaluate(() =>
		document.documentElement.setAttribute("data-test-swup", "active"),
	);
}

async function expectIndexable(page: Page, path: string) {
	const expected = SITE_ORIGIN + path;
	await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
		"href",
		expected,
	);
	await expect(page.locator('head meta[property="og:url"]')).toHaveAttribute(
		"content",
		expected,
	);
	await expect(
		page.locator('head meta[name="robots"][content*="noindex" i]'),
	).toHaveCount(0);
}

for (const item of cases) {
	test(`route renders: ${item.path}`, async ({ page }) => {
		const response = await page.goto(item.path, { waitUntil: "load" });
		expect(response?.status()).toBe(200);
		await expectIndexable(page, item.path);

		const english = item.path.startsWith("/en/");
		const locale = english ? "en" : "ja";
		const path = item.path.replace(/^\/en\//, "/");
		await expect(page.locator("html")).toHaveAttribute("lang", locale);
		await expect(page.locator("#navbar")).toHaveAttribute("lang", locale);
		await expect(page.locator("#sidebar")).toHaveAttribute("lang", locale);
		if (!hasPosts)
			await expect(page.locator("#tags, #categories")).toHaveCount(0);
		if (path === "/playlists/") {
			const navigation = page.getByRole("navigation", {
				name: english ? "Choose a playlist" : "プレイリストを選ぶ",
			});
			await expect(navigation.getByRole("link").first()).toBeVisible();
			await expect(page.locator("main [data-am-title]").first()).toBeVisible();
			await expect(page.locator("iframe")).toHaveCount(0);
		}
		if (path === "/") {
			const headings = [];
			if (hasPosts) headings.push(english ? "Categories" : "カテゴリ");
			if (posts.some((post) => post.ja?.tags.length))
				headings.push(english ? "Tags" : "タグ");
			await expect(
				page.locator("#sidebar-sticky").getByRole("heading", { level: 2 }),
			).toHaveText(headings);
			// Local and PR builds never fetch the production analytics report.
			await expect(
				page.locator("[data-post-views], #popular-heading, #popular-posts"),
			).toHaveCount(0);
		}
		const skip = page.getByRole("link", {
			name: english ? "Skip to main content" : "本文へスキップ",
			exact: true,
		});
		await expect(skip).toHaveAttribute("href", "#swup-container");
		await expect(page.locator("main#swup-container")).toHaveAttribute(
			"tabindex",
			"-1",
		);
		const feed = page.locator(
			'head link[rel~="alternate"][type="application/rss+xml"]',
		);
		await expect(feed).toHaveCount(1);
		await expect(feed).toHaveAttribute(
			"href",
			english ? "/en/rss.xml" : "/rss.xml",
		);
		const toggle = page.locator(".language-switch:visible");
		await expect(toggle.locator("[aria-current]")).toHaveText(
			locale.toUpperCase(),
		);
		for (const [language, href] of [
			["ja", path],
			["en", `/en${path}`],
			["x-default", path],
		]) {
			await expect(
				page.locator(`head link[hreflang="${language}"]`),
			).toHaveAttribute("href", SITE_ORIGIN + href);
			if (language !== "x-default") {
				await expect(
					toggle.locator(`a[hreflang="${language}"]`),
				).toHaveAttribute("href", href);
			}
		}

		// count() does not wait; toBeVisible() retries until the landmark is rendered
		await expect(page.locator(item.ready).first()).toBeVisible();
	});
}

test("Swup does not refetch pages on language switch or preload hovered links", async ({
	page,
}) => {
	const paths: string[] = [];
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (request.method() === "GET" && path.endsWith("/")) paths.push(path);
	});

	await page.goto(markdownPath);
	await waitForSwup(page);
	await page.locator('.language-switch a[hreflang="en"]').click();
	await expect(page).toHaveURL(`/en${markdownPath}`);
	await waitForSwup(page);
	await page.locator('#navbar a[aria-label="Archive"]').hover();
	await page.locator('#navbar a[aria-label="Home"]').click();
	await expectIndexable(page, "/en/");
	expect(paths).toEqual([markdownPath, `/en${markdownPath}`, "/en/"]);
});

test("switching language follows the current Swup page, retains filters and loads the matching UI", async ({
	page,
}) => {
	await page.goto("/");
	await waitForSwup(page);
	await expect(page.locator("#scheme-switch")).toBeVisible();
	await page.locator('#navbar a[aria-label="About"]').click();
	const english = page.locator('.language-switch a[hreflang="en"]');
	const japanese = page.locator('.language-switch a[hreflang="ja"]');
	await expect(english).toHaveAttribute("href", "/en/about/");
	await expect(english).toHaveAttribute("data-no-swup");
	await english.focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/\/en\/about\/$/);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.locator("#site-search-desktop")).toHaveAttribute(
		"placeholder",
		"Search",
	);
	await expect(
		page.locator('#navbar a[aria-label="Subscribe via RSS"]'),
	).toHaveAttribute("href", "/en/rss.xml");
	await expect(
		page
			.locator(".footer:visible")
			.getByRole("link", { name: "Privacy Policy" }),
	).toHaveAttribute("href", "/en/privacy/");
	expect(await readJsonLd(page)).toMatchObject({
		"@type": "ProfilePage",
		url: `${SITE_ORIGIN}/en/about/`,
		mainEntity: AUTHOR,
	});
	await waitForSwup(page);
	await markDocument(page);
	await page.locator('#navbar a[aria-label="Home"]').click();
	await expect(page).toHaveURL(/\/en\/$/);
	await expect(page.locator("body")).toHaveClass(/lg:is-home/);
	await expect(japanese).toHaveAttribute("href", "/");
	const archive = archivePath;
	await page
		.locator(
			firstTag
				? `#tags a[href="/en${archive}"]`
				: '#navbar a[href="/en/archive/"]:visible',
		)
		.click();
	await expect(japanese).toHaveAttribute("href", archive);
	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
	if (hasPosts) await expect(page.locator("main")).toContainText(/\d+ posts?/);
	else await expect(page.locator("main [data-empty-posts]")).toBeVisible();
	await page.goBack();
	await expect(japanese).toHaveAttribute("href", "/");
	await page.goForward();
	await expect(japanese).toHaveAttribute("href", archive);
	await japanese.click();
	await expect(page).toHaveURL(archive);
	await expect(page.locator("html")).toHaveAttribute("lang", "ja");
	await expect(page.locator("html")).not.toHaveAttribute("data-test-swup");
	if (hasPosts)
		await expect(page.locator("main")).toContainText(/\d+ 件の投稿/);
	else await expect(page.locator("main [data-empty-posts]")).toBeVisible();
});

test("a link across languages in article content also replaces the shared UI", async ({
	page,
}) => {
	await page.goto(`/en${markdownPath}`);
	await waitForSwup(page);
	// Untranslated posts can contain ordinary Markdown links to Japanese pages.
	await page.locator("main .custom-md").evaluate((body) => {
		const link = document.createElement("a");
		link.textContent = "Japanese profile";
		link.href = "/about/";
		body.append(link);
	});
	await page.getByRole("link", { name: "Japanese profile" }).click();
	await expect(page.locator("#experience-heading")).toHaveText("職歴");
	await expect(page.locator("#navbar")).toHaveAttribute("lang", "ja");
	await expect(page.locator("#site-search-desktop")).toHaveAttribute(
		"placeholder",
		"検索",
	);
	await expect(page.locator(".language-switch [aria-current]")).toHaveText(
		"JA",
	);
});

test("mobile language switching works in dark mode for Markdown pages", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(markdownPath);
	await page.locator('.language-switch a[hreflang="en"]').click();
	await expect(page).toHaveURL(`/en${markdownPath}`);
	await expect(page.locator("html")).toHaveClass(/dark/);
	if (hello) {
		await expect(page.locator("#post-container")).toContainText(
			"I’ve launched my tech blog",
		);
		await expect(
			page.locator('#post-container a[rel="author"]'),
		).toHaveAttribute("href", "/en/about/");
		await expect(
			page.locator('#post-container a[href="/en/archive/?category=General"]'),
		).toBeVisible();
		await expect(page.locator("#toc a").first()).toHaveAttribute(
			"href",
			"#introduction",
		);
		expect(await readJsonLd(page)).toMatchObject({
			inLanguage: "en",
			author: AUTHOR,
		});
	} else {
		await expect(page.locator("#experience-heading")).toHaveText("Experience");
	}
});

test("mobile language switching preserves playlist anchors in dark mode @playlist-chromium", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(`/en${markdownPath}`);
	await expect(page.locator("html")).toHaveClass(/dark/);
	await page.locator("#nav-menu-switch").click();
	await page.locator('#nav-menu-panel a[href="/en/playlists/"]').click();
	await expect(
		page.getByRole("button", { name: /^Play a 30-second preview/ }).first(),
	).toBeVisible();
	const shortcuts = page.getByRole("navigation", { name: "Choose a playlist" });
	await shortcuts.locator('a[href="#replay-all-time"]').click();
	const japanese = page.locator('.language-switch a[hreflang="ja"]');
	await expect(japanese).toHaveAttribute("href", "/playlists/#replay-all-time");
	await japanese.click();
	await expect(page).toHaveURL(/\/playlists\/#replay-all-time$/);
	await expect(
		page.getByRole("navigation", { name: "プレイリストを選ぶ" }),
	).toBeVisible();
});

async function skipToContent(page: Page) {
	const link = page.locator("#skip-to-content");
	await expect(link).not.toBeInViewport();
	await page.keyboard.press(tabKey(page));
	await expect(link).toBeFocused();
	await expect(link).toBeInViewport({ ratio: 1 });
	expect(
		await link.evaluate((el) => {
			const { x, y, width, height } = el.getBoundingClientRect();
			return el.contains(
				document.elementFromPoint(x + width / 2, y + height / 2),
			);
		}),
	).toBe(true);
	await page.keyboard.press("Enter");
	const main = page.getByRole("main");
	await expect(main).toBeFocused();
	await expect(main).toHaveCSS("outline-style", "solid");
	await expect(link).not.toBeInViewport();
	// A short page may run out of scroll room before it reaches scroll-margin-top.
	expect(
		await main.evaluate((el) => {
			const { top, left, width } = el.getBoundingClientRect();
			const margin = Number.parseFloat(getComputedStyle(el).scrollMarginTop);
			const atEnd =
				Math.ceil(scrollY + innerHeight) >=
				document.documentElement.scrollHeight;
			return (
				(top <= margin + 1 || atEnd) &&
				el.contains(document.elementFromPoint(left + width / 2, top + 8))
			);
		}),
	).toBe(true);
	await page.keyboard.press(tabKey(page));
	await expect(page.locator("main :focus")).toHaveCount(1);
}

test("the skip link targets the current Swup content and preserves history", async ({
	page,
}) => {
	const source = hasPosts ? archivePath : "/archive/?tag=Blog";
	await page.goto(source);
	await waitForSwup(page);
	await skipToContent(page);
	await expect(page).toHaveURL(source);
	await expect(
		page.locator('.language-switch a[hreflang="en"]'),
	).toHaveAttribute("href", `/en${source}`);
	// The previous animation spacer must not add three viewports of blank space.
	const heights = await page.evaluateHandle(() => {
		const values: number[] = [];
		document.addEventListener(
			"swup:visit:end",
			() => {
				values.push(
					document.getElementById("page-height-extend")?.clientHeight ?? 0,
				);
			},
			{ once: true },
		);
		return values;
	});
	const destination = page.locator(
		`main a[href=${JSON.stringify(articlePath)}]`,
	);
	await destination.click();
	await expect.poll(() => heights.jsonValue()).toEqual([0]);
	await skipToContent(page);
	await expect(page).toHaveURL(articlePath);
	await page.goBack();
	await expect(page).toHaveURL(source);
	await expect(destination).toBeVisible();
});

test("the skip link preserves the selected playlist in dark mode @playlist-detail", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto("/en/playlists/");
	await page.locator('main a[href="#replay-all-time"]').click();
	const link = page.locator("#skip-to-content");
	await link.focus();
	await expect(link).toBeInViewport({ ratio: 1 });
	await page.keyboard.press("Enter");
	await expect(page.locator("main")).toBeFocused();
	await expect(page).toHaveURL("/en/playlists/#replay-all-time");
	await expect(page.locator("main h1")).toBeInViewport();
});

test.describe("static navigation", () => {
	test.use({ javaScriptEnabled: false });

	test("playlist links remain available when a list opens without JavaScript", async ({
		page,
	}) => {
		for (const root of ["/", "/en/"]) {
			await page.goto(`${root}playlists/`);
			const list = await firstTrackList(page);
			const link = list.locator("li a[href]").first();
			await expect(link).toBeHidden();
			await list.locator("summary").press("Enter");
			await expect(link).toBeVisible();
			const href = new URL((await link.getAttribute("href")) ?? "");
			expect(href.hostname).toBe(
				root === "/" ? "music.apple.com" : "geo.music.apple.com",
			);
			await expect(link.locator("[data-am-title]")).not.toBeEmpty();
		}
	});

	test("post actions still offer sharing links without JavaScript", async ({
		page,
	}) => {
		test.skip(!hasPosts, "No published post to share.");
		await page.goto(articlePath);
		const footer = page.locator("#post-container .post-actions");
		await expect(footer.getByRole("button")).toHaveCount(0);
		for (const name of ["X で共有", "はてなブックマーク"]) {
			const link = footer.getByRole("link", { name });
			await expect(link).toBeVisible();
			const url = new URL(
				await link.evaluate((el: HTMLAnchorElement) => el.href),
			);
			expect(url.searchParams.get("url")).toBe(
				new URL(articlePath, SITE_ORIGIN).href,
			);
		}
	});

	test("the first Tab reaches the skip link without JavaScript", async ({
		page,
	}) => {
		for (const [path, width] of [
			["/", 1280],
			["/en/", 320],
		] as const) {
			await page.setViewportSize({ width, height: 720 });
			await page.goto(path);
			await skipToContent(page);
			await expect(page).toHaveURL(`${path}#swup-container`);
		}
	});

	test("language links and privacy pages work without JavaScript", async ({
		page,
	}) => {
		await page.goto("/privacy/");
		await page.locator('.language-switch a[hreflang="en"]').click();
		await expect(page.locator("main h1")).toContainText("Privacy Policy");
		await expect(
			page.locator('.custom-md a[href="/en/playlists/"]'),
		).toHaveText("Playlists");
		await page.locator('.custom-md a[href="/en/about/"]').click();
		await expect(page.locator("#experience-heading")).toHaveText("Experience");
		await page.locator('.language-switch a[hreflang="ja"]').click();
		await expect(page.locator("#experience-heading")).toHaveText("職歴");
	});
});

test("the English 404 is a localized Workers fallback without indexable metadata", async ({
	page,
	request,
}) => {
	const fallback = await request.get("/en/404.html");
	expect(await fallback.text()).toContain("Page not found");
	await page.goto("/en/404/");
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(page.locator("main h1")).toHaveText("Page not found");
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
		"content",
		"noindex",
	);
	await expect(
		page.locator('head link[rel="canonical"], head link[hreflang]'),
	).toHaveCount(0);
	await expect(
		page.getByRole("link", { name: "Back to home" }),
	).toHaveAttribute("href", "/en/");
});

test("the Svelte islands draw their icons from build-time data", async ({
	page,
}) => {
	await page.goto("/", { waitUntil: "load" });

	// Every icon is an inline <svg> with its set's box; an icon fetched by name
	// would never render here, because remote requests are aborted
	const square = "0 0 24 24";
	const themeIcons = page.locator("#scheme-switch svg");
	await expect(themeIcons).toHaveCount(3);
	for (const icon of await themeIcons.all()) {
		await expect(icon).toHaveAttribute("viewBox", square);
	}
	await expect(page.locator("#light-dark-panel svg")).toHaveCount(3);
	await expect(page.locator("#search-bar svg")).toHaveAttribute(
		"viewBox",
		square,
	);
	await expect(page.locator("#search-switch svg")).toHaveAttribute(
		"viewBox",
		square,
	);
	await expect(page.locator("#search-bar-inside svg")).toHaveAttribute(
		"viewBox",
		square,
	);
	await expect(
		page.locator('#display-setting button[aria-label="既定の色に戻す"] svg'),
	).toHaveAttribute("viewBox", "0 0 512 512");

	// The result arrow keeps chevron-right's own 320-wide box
	await page.locator("#search-bar input").fill(searchQuery);
	const resultIcon = page.locator(
		`#search-panel a[href="${markdownPath}"] svg`,
	);
	await expect(resultIcon).toHaveAttribute("viewBox", "0 0 320 512");
	await expect(resultIcon.locator("path")).toHaveCount(1);
});

test("search fields expose stable form metadata and accessible names", async ({
	page,
}) => {
	await page.goto("/", { waitUntil: "load" });

	const desktopSearch = page.locator("#search-bar input");
	const mobileSearch = page.locator("#search-bar-inside input");
	await expect(desktopSearch).toHaveAttribute("id", "site-search-desktop");
	await expect(mobileSearch).toHaveAttribute("id", "site-search-mobile");
	await expect(desktopSearch).toHaveAttribute("type", "search");
	await expect(mobileSearch).toHaveAttribute("type", "search");
	await expect(desktopSearch).toHaveAccessibleName("検索");
	await page.setViewportSize({ width: 390, height: 844 });
	// The closed search panel keeps its input out of view and out of the Tab order
	await expect(mobileSearch).toBeHidden();
	await page.locator("#search-switch").click();
	await expect(mobileSearch).toBeVisible();
	await expect(mobileSearch).toHaveAccessibleName("検索");
});

test("desktop search clears results when its query is emptied", async ({
	page,
}) => {
	await page.goto("/", { waitUntil: "load" });

	const searchInput = page.locator("#search-bar input");
	const searchPanel = page.locator("#search-panel");
	const result = searchPanel.locator(`a[href="${markdownPath}"]`);
	await expect(searchInput).toBeVisible();

	await searchInput.fill(searchQuery);
	await expect(result).toBeVisible();

	await searchInput.fill("");
	await expect(result).toHaveCount(0);
	await expect(searchPanel).toHaveClass(/float-panel-closed/);
});

test("mobile search clears results without closing its input panel", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/", { waitUntil: "load" });

	const searchSwitch = page.locator("#search-switch");
	const searchInput = page.locator("#site-search-mobile");
	const searchPanel = page.locator("#search-panel");
	const result = searchPanel.locator(`a[href="${markdownPath}"]`);
	await expect(searchSwitch).toBeVisible();
	await searchSwitch.click();
	await expect(searchInput).toBeVisible();

	await searchInput.fill(searchQuery);
	await expect(result).toBeVisible();

	await searchInput.fill("");
	await expect(result).toHaveCount(0);
	await expect(searchPanel).not.toHaveClass(/float-panel-closed/);
	await expect(searchInput).toBeVisible();
});

// Count actual calls, including searches whose results would be discarded.
async function recordSearchQueries(page: Page) {
	await page.waitForFunction(() => "pagefind" in window);
	return page.evaluateHandle(() => {
		const calls: (string | null)[] = [];
		window.pagefind = {
			search: async (query) => {
				calls.push(query);
				return { results: [] };
			},
		};
		return calls;
	});
}

test("search coalesces rapid edits and drops a scheduled query on Swup navigation", async ({
	page,
}) => {
	await page.clock.install();
	await page.goto("/");
	const input = page.locator("#site-search-desktop");
	await input.focus();
	const queries = await recordSearchQueries(page);
	await page.clock.pauseAt(Date.now() + 60_000);
	await input.fill("Hel");
	await page.clock.fastForward(200);
	await input.fill(" Hello ");
	await page.clock.fastForward(200);
	expect(await queries.jsonValue()).toEqual([]);
	await page.clock.fastForward(100);
	expect(await queries.jsonValue()).toEqual(["Hello"]);

	await input.fill("typing");
	await page.locator("#scheme-switch").hover();
	await page.clock.fastForward(300);
	await expect(input).toBeFocused();
	await expect(page.locator("#light-dark-panel")).toBeHidden();
	expect(await queries.jsonValue()).toEqual(["Hello", "typing"]);

	await input.fill("next");
	await page.evaluate(() =>
		document.dispatchEvent(new Event("swup:visit:start")),
	);
	await page.clock.fastForward(500);
	expect(await queries.jsonValue()).toEqual(["Hello", "typing"]);
});

for (const device of ["desktop", "mobile"]) {
	test(`${device} loads Pagefind once on first search interaction, even across Swup visits`, async ({
		page,
	}) => {
		const mobile = device === "mobile";
		if (mobile) await page.setViewportSize({ width: 390, height: 844 });
		const requests: string[] = [];
		page.on("request", (request) => {
			const path = new URL(request.url()).pathname;
			if (path.startsWith("/pagefind/"))
				requests.push(`${request.method()} ${path}`);
		});
		await page.goto("/");
		await waitForSwup(page);
		await markDocument(page);
		await followSwupLink(page.locator('main .content-tabs a[href="/bits/"]'));
		await expect(
			page.locator('main .content-tabs [aria-current="page"]'),
		).toHaveText("Bits");
		expect(requests).toEqual([]);

		const input = page.locator(`#site-search-${device}`);
		const open = () =>
			mobile ? page.locator("#search-switch").click() : input.focus();
		await open();
		await page.waitForFunction(() => !!window.pagefind);
		const loader = await page.evaluateHandle(() => window.loadPagefind);
		await input.fill("depatrol");
		await followSwupLink(page.locator('#search-panel a[href="/about/"]'));
		await expect(page.locator("main #personal-projects-heading")).toBeVisible();
		await expect(page.locator("html")).toHaveAttribute(
			"data-test-swup",
			"active",
		);
		await open();
		await input.fill(searchQuery);
		await expect(
			page.locator(`#search-panel a[href="${markdownPath}"]`),
		).toBeVisible();
		expect(
			await loader.evaluate((original) => window.loadPagefind === original),
		).toBe(true);
		expect(
			requests.filter((request) => request.endsWith("/pagefind.js")),
		).toEqual(["GET /pagefind/pagefind.js"]);
	});

	test(`${device} search waits for IME confirmation and searches the final value once`, async ({
		page,
	}) => {
		const mobile = device === "mobile";
		if (mobile) await page.setViewportSize({ width: 390, height: 844 });
		await page.clock.install();
		await page.goto("/");
		if (mobile) await page.locator("#search-switch").click();
		const input = page.locator(`#site-search-${device}`);
		await input.focus();
		const queries = await recordSearchQueries(page);
		await page.clock.pauseAt(Date.now() + 60_000);

		// Starting a conversion must also cancel a scheduled plain-text search.
		await input.fill("a");
		await input.dispatchEvent("compositionstart");
		// Escape belongs to the IME even when the browser omits isComposing.
		await input.dispatchEvent("keydown", { key: "Escape", bubbles: true });
		await expect(input).toBeFocused();
		await expect(input).toHaveValue("a");
		await page.clock.fastForward(500);
		await input.evaluate((field: HTMLInputElement) => {
			field.value = "かいせつ";
			field.dispatchEvent(
				new InputEvent("input", { bubbles: true, isComposing: true }),
			);
		});
		await page.clock.fastForward(500);
		expect(await queries.jsonValue()).toEqual([]);
		await expect(page.locator("#search-status")).toBeEmpty();

		// Some IMEs send a final input after compositionend, others don't.
		await input.evaluate((field: HTMLInputElement) => {
			field.value = "開設";
			field.dispatchEvent(
				new CompositionEvent("compositionend", { bubbles: true }),
			);
		});
		if (mobile) await input.dispatchEvent("input");
		await page.clock.fastForward(299);
		expect(await queries.jsonValue()).toEqual([]);
		await page.clock.fastForward(1);
		expect(await queries.jsonValue()).toEqual(["開設"]);
		await expect(page.locator("#site-search-desktop")).toHaveValue("開設");
		await expect(page.locator("#site-search-mobile")).toHaveValue("開設");
		await expect(input).toBeFocused();
	});
}

for (const [path, message] of [
	["/", "日本語の検索結果は0件です。"],
	["/en/", "No results in English."],
]) {
	test(`search reports results in the active language: ${path}`, async ({
		page,
	}) => {
		for (const mobile of [false, true]) {
			await page.setViewportSize({ width: mobile ? 320 : 1280, height: 740 });
			await page.emulateMedia({ colorScheme: mobile ? "dark" : "light" });
			await page.goto(path);
			if (mobile) await page.locator("#search-switch").click();
			const field = page.locator(mobile ? "#search-bar-inside" : "#search-bar");
			const input = field.getByRole("searchbox");
			const panel = page.locator("#search-panel");
			const status = page.locator("#search-status");
			await input.focus();
			const [accent] = await resolveColors(page, ["var(--primary-text)"]);
			await expect(field).toHaveCSS("outline-color", accent);
			await expect(field).toHaveCSS("outline-style", "solid");
			await expect(field).toHaveCSS("outline-width", "2px");
			const [readableText] = await resolveColors(page, [
				`color-mix(in oklab, ${mobile ? "white" : "black"} 75%, transparent)`,
			]);
			await expect(input).toHaveCSS("color", readableText);
			if (mobile) await expect(input).toHaveCSS("color-scheme", "dark");
			await expect(status).toHaveRole("status");
			await expect(status).toHaveAttribute("aria-atomic", "true");
			await expect(status).toBeEmpty();
			await input.fill("zzxqvnomatchqq");
			await expect(panel.getByText(message)).toBeVisible();
			await expect(status).toHaveText(message);
			await expect(panel.locator("a")).toHaveCount(0);
			await input.press("Escape");
			await expect(input).toHaveValue("");
			await expect(input).toBeFocused();
			await expect(status).toBeEmpty();
			await input.fill(searchQuery);
			await expect(
				panel.locator(`a[href="${path}${markdownPath.slice(1)}"]`),
			).toBeVisible();
			const links = panel.getByRole("link");
			const count = await links.count();
			await expect(status).toHaveText(
				path === "/"
					? `日本語の検索結果は${count}件です。`
					: `${count} ${count === 1 ? "result" : "results"} in English.`,
			);
			await expect(input).toBeFocused();
			await input.press(tabKey(page));
			await expect(links.first()).toBeFocused();
			await input.fill("zzxqvnomatchqq");
			await expect(status).toHaveText(message);
			await input.fill("   ");
			await expect(status).toBeEmpty();
			if (mobile) await expect(input).toBeVisible();
			else await expect(panel).toBeHidden();
		}
	});
}

test("a slow Pagefind load resumes only the last query without flashing a no-results message", async ({
	page,
}) => {
	await page.clock.install();
	const { promise, resolve } = Promise.withResolvers<void>();
	await page.route("**/pagefind/pagefind.js", async (route) => {
		await promise;
		await route.continue();
	});
	await page.goto("/", { waitUntil: "domcontentloaded" });
	const input = page.locator("#site-search-desktop");
	const panel = page.locator("#search-panel");
	try {
		await input.fill("zzxqvnomatchqq");
		await page.clock.fastForward(300);
		await input.fill(searchQuery);
		await page.clock.fastForward(300);
		await expect(page.locator("#search-status")).toBeEmpty();
		await expect(panel).toBeHidden();
	} finally {
		resolve();
	}
	await expect(panel.locator(`a[href="${markdownPath}"]`)).toBeVisible();
	await expect(page.locator("#search-status")).toHaveText(
		/^日本語の検索結果は[1-9]\d*件です。$/,
	);
});

test("a failed search module does not look like zero matches", async ({
	page,
}) => {
	await page.route("**/pagefind/pagefind.js", (route) => route.abort());
	await page.goto("/en/");
	await page.locator("#site-search-desktop").fill("Hello");
	const error = "Search is unavailable. Please reload the page.";
	await expect(page.locator("#search-status")).toHaveText(error);
	await expect(page.locator("#search-panel").getByText(error)).toBeVisible();
});

test("Escape from a result returns to the desktop field without running the query again", async ({
	page,
}) => {
	await page.goto("/");
	const input = page.locator("#site-search-desktop");
	const panel = page.locator("#search-panel");
	await input.fill(searchQuery);
	const link = panel.locator(`a[href="${markdownPath}"]`);
	await expect(link).toBeVisible();
	const queries = await recordSearchQueries(page);
	await link.press("Escape");
	await expect(input).toBeFocused();
	await expect(input).toHaveValue(searchQuery);
	await expect(panel).toHaveJSProperty("inert", true);
	await expect(page.locator("#search-status")).toBeEmpty();
	await expect(panel).toBeHidden();
	await input.click();
	await expect(link).toBeVisible();
	expect(await queries.jsonValue()).toEqual([]);
});

test("reopening mobile search retries the query and removes a temporary error", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/en/");
	const button = page.locator("#search-switch");
	const panel = page.locator("#search-panel");
	await button.click();
	await page.waitForFunction(() => !!window.pagefind);
	await page.evaluate(() => {
		const original = window.pagefind;
		window.pagefind = {
			search: async () => {
				window.pagefind = original;
				throw new Error("Temporary search failure");
			},
		};
	});
	await page.locator("#site-search-mobile").fill("depatrol");
	const status = page.locator("#search-status");
	await expect(status).toContainText("Search is unavailable");
	await button.click();
	await expect(panel).toBeHidden();
	await button.click();
	await expect(panel.locator('a[href="/en/about/"]')).toBeVisible();
	await expect(status).toHaveText(/^[1-9]\d* results? in English\.$/);
	await expect(panel).not.toContainText("Search is unavailable");
});

// Pause a result after Pagefind finds it but before its data reaches Svelte.
async function startPendingSearch(page: Page, query = "Delayed") {
	await page.locator("#site-search-desktop").focus();
	await page.waitForFunction(() => "pagefind" in window);
	const pending = await page.evaluateHandle(() => {
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		window.pagefind = {
			search: async () => ({
				results: [
					{
						data: async () => {
							started.resolve();
							await release.promise;
							return {
								url: "/delayed-result/",
								meta: { title: "Delayed" },
								excerpt: "Delayed",
							};
						},
					},
				],
			}),
		};
		return { started: started.promise, release: release.resolve };
	});
	await page.locator("#site-search-desktop").fill(query);
	await pending.evaluate(({ started }) => started);
	return () =>
		pending.evaluate(async ({ release }) => {
			release();
			// Give the resolved search and Svelte a chance to render stale results.
			await new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			);
		});
}

test("search clears the announcement between queries with the same count", async ({
	page,
}) => {
	await page.goto("/en/");
	const status = page.locator("#search-status");
	const first = await startPendingSearch(page);
	await first();
	await expect(status).toHaveText("1 result in English.");
	const second = await startPendingSearch(page, "Another");
	await expect(status).toBeEmpty();
	await expect(page.locator("#search-panel a")).toBeVisible();
	await second();
	await expect(status).toHaveText("1 result in English.");
});

test("switching to settings drops a pending result but refocusing search runs the latest query", async ({
	page,
}) => {
	await page.goto("/");
	const input = page.locator("#site-search-desktop");
	const panel = page.locator("#search-panel");
	await input.fill("depatrol");
	await expect(panel.locator('a[href="/about/"]')).toBeVisible();
	const release = await startPendingSearch(page);
	await page.locator("#display-settings-switch").press("Enter");
	await expect(page.locator("#display-setting")).toBeVisible();
	await release();
	const delayed = panel.locator('a[href="/delayed-result/"]');
	await expect(delayed).toHaveCount(0);
	await input.focus();
	await expect(input).toHaveValue("Delayed");
	await expect(delayed).toBeVisible();
	await expect(page.locator("#display-setting")).toBeHidden();
});

for (const action of ["clear", "compose"] as const) {
	test(`desktop search discards an in-flight result on ${action}`, async ({
		page,
	}) => {
		await page.goto("/");
		const input = page.locator("#site-search-desktop");
		const panel = page.locator("#search-panel");
		const release = await startPendingSearch(page);
		await expect(page.locator("#search-status")).toBeEmpty();
		if (action === "clear") await input.clear();
		else await input.dispatchEvent("compositionstart");
		await release();
		await expect(panel.locator("a")).toHaveCount(0);
		await expect(page.locator("#search-status")).toBeEmpty();
		await expect(panel).toHaveClass(/float-panel-closed/);
	});
}

const navbarShortcuts = [
	{ name: "RSS で購読", href: "/rss.xml" },
	{ name: "GitHub", href: "https://github.com/necofuryai/necofuryai.dev" },
];

// The navbar is a single flex row. When it runs out of room its controls either
// overflow the card or get squeezed, so check both: every visible control stays
// inside the card's content box, and the square buttons stay square. A page
// scroll check would miss this, because a small overflow stays in the viewport.
async function expectNavbarRowInsideCard(page: Page, label: string) {
	const row = await page.evaluate(() => {
		const card = document.querySelector("#navbar > .card-base");
		if (!card) throw new Error("#navbar > .card-base not found");
		const box = card.getBoundingClientRect();
		const style = getComputedStyle(card);
		return {
			desktop: window.innerWidth >= 1024,
			left: box.left + Number.parseFloat(style.paddingLeft),
			right: box.right - Number.parseFloat(style.paddingRight),
			controls: [...card.querySelectorAll("a, button, input")]
				.filter(
					(element) =>
						element.getBoundingClientRect().width > 0 &&
						!element.closest(".float-panel, #light-dark-panel"),
				)
				.map((element) => {
					const rect = element.getBoundingClientRect();
					return {
						name:
							element.getAttribute("aria-label") ||
							element.id ||
							element.textContent?.trim(),
						button: element.tagName === "BUTTON",
						left: rect.left,
						right: rect.right,
						width: rect.width,
						height: rect.height,
					};
				}),
		};
	});
	expect(row.controls.length, label).toBeGreaterThan(3);
	for (const control of row.controls) {
		const where = `${control.name} at ${label}`;
		expect(control.left, where).toBeGreaterThanOrEqual(row.left - 0.5);
		expect(control.right, where).toBeLessThanOrEqual(row.right + 0.5);
		if (control.button) {
			expect(control.width, where).toBeCloseTo(control.height, 0);
		}
	}
	// The two icon links must keep their hit areas alongside the fixed search field.
	if (row.desktop) {
		const [theme, rss, github] = row.controls.slice(-3);
		expect([theme.name, rss.name, github.name], label).toEqual([
			"表示テーマ",
			...navbarShortcuts.map((link) => link.name),
		]);
		expect(rss.left, label).toBeGreaterThanOrEqual(theme.right - 0.5);
		expect(github.left, label).toBeGreaterThanOrEqual(rss.right - 0.5);
		for (const link of [rss, github]) {
			expect(link.width, label).toBeCloseTo(44, 0);
			expect(link.height, label).toBeCloseTo(44, 0);
		}
	}
}

test("the navbar row fits its card and moves the links into the menu below lg", async ({
	page,
}) => {
	// The links share the lg breakpoint with the desktop search field, and the
	// root font size changes at md, so check both sides of md and lg. 320px is
	// the width WCAG 1.4.10 asks content to reflow at; below 400px the site
	// title drops its home icon to fit
	for (const [width, height, inlineLinks] of [
		[320, 640, false],
		[359, 780, false],
		[360, 780, false],
		[400, 780, false],
		[440, 780, false],
		[767, 1024, false],
		[768, 1024, false],
		[834, 1112, false],
		[1023, 768, false],
		[1024, 768, true],
		[1280, 720, true],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto("/", { waitUntil: "load" });
		await expect(page.locator("#scheme-switch")).toBeVisible();
		const aboutLink = page.locator('#navbar a[aria-label="About"]');
		const menuSwitch = page.locator("#nav-menu-switch");
		if (inlineLinks) {
			await expect(aboutLink).toBeVisible();
			await expect(menuSwitch).toBeHidden();
			await expect(page.locator("#site-search-desktop")).toBeVisible();
		} else {
			await expect(aboutLink).toBeHidden();
			await expect(menuSwitch).toBeVisible();
			await expect(page.locator("#search-switch")).toBeVisible();
		}
		await expectNavbarRowInsideCard(page, `${width}x${height}`);
		await expect(
			page.locator('.language-switch a[hreflang="en"]'),
		).toBeVisible();

		const navbar = page.locator("#navbar");
		const menu = page.locator("#nav-menu-panel");
		if (!inlineLinks) {
			for (const { name } of navbarShortcuts) {
				const link = navbar.getByRole("link", { name, exact: true });
				await expect(link).toHaveCount(0);
			}
			await menuSwitch.click();
			const menuAbout = menu.locator('a[href="/about/"]');
			await expect(menuAbout).toBeVisible();
			const menuRight = await menu.evaluate(
				(panel) => panel.getBoundingClientRect().right,
			);
			expect(menuRight).toBeLessThanOrEqual(width);
		}
		const container = inlineLinks ? navbar : menu;
		for (const { name, href } of navbarShortcuts) {
			const link = container.getByRole("link", { name, exact: true });
			await expect(link).toBeVisible();
			await expect(link).toHaveAttribute("href", href);
			await expect(link).toHaveAttribute("target", "_blank");
			await expect(link).toHaveAttribute("rel", /(?:^|\s)noopener(?:\s|$)/);
			await expect(link).toHaveText(inlineLinks ? "" : name, {
				useInnerText: true,
			});
			if (inlineLinks) await expect(link.locator("svg")).toBeVisible();
		}
	}
});

test("the open menu fits a short landscape viewport and hides at lg", async ({
	page,
}) => {
	await page.setViewportSize({ width: 844, height: 320 });
	await page.goto("/");
	await page.locator("#nav-menu-switch").click();
	const menu = page.locator("#nav-menu-panel");
	const github = menu.getByRole("link", { name: "GitHub" });
	await expect(menu).toBeInViewport({ ratio: 1 });
	await github.scrollIntoViewIfNeeded();
	await expect(github).toBeInViewport({ ratio: 1 });

	await page.setViewportSize({ width: 1024, height: 768 });
	await expect(menu).toBeHidden();
	await expect(menu).toHaveJSProperty("inert", true);
	await page.setViewportSize({ width: 844, height: 320 });
	await expect(menu).toBeHidden();
});

test("desktop search keeps the header still on focus and blur", async ({
	page,
}) => {
	for (const [width, height, fieldWidth] of [
		[1024, 768, 192],
		[1279, 800, 192],
		[1280, 720, 240],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto("/", { waitUntil: "load" });
		await expect(page.locator("#scheme-switch")).toBeVisible();
		await page.evaluate(() => document.fonts.ready);
		// Disable transitions so any change of width is measured at its endpoint.
		await page.addStyleTag({
			content: "#site-search-desktop { transition: none !important; }",
		});
		const positions = () =>
			page
				.locator(
					'#navbar a[aria-label="About"], .language-switch a, #site-search-desktop, #scheme-switch',
				)
				.evaluateAll((controls) =>
					controls.map((control) => {
						const { left, width } = control.getBoundingClientRect();
						return [left, width];
					}),
				);
		const searchInput = page.locator("#site-search-desktop");
		await expect(searchInput).toHaveCSS("width", `${fieldWidth}px`);
		const before = await positions();
		await searchInput.focus();
		await expect(searchInput).toHaveCSS("width", `${fieldWidth}px`);
		expect(await positions()).toEqual(before);
		await expectNavbarRowInsideCard(page, `${width}x${height} focused`);
		await searchInput.blur();
		expect(await positions()).toEqual(before);
	}
});

test("mobile language links have separate tap areas even while resizing", async ({
	page,
}) => {
	await page.goto("/en/");
	await expect(page.locator("#scheme-switch")).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	for (const width of [320, 359, 360, 374, 375, 390, 400, 440, 768, 1023]) {
		await page.setViewportSize({ width, height: 760 });
		await expectNavbarRowInsideCard(page, `${width}px English`);
		const [title, ja, en, search] = await page
			.locator("#navbar > .card-base > a, .language-switch a, #search-switch")
			.evaluateAll((controls) =>
				controls.map((control) => {
					const { left, right, height, width } =
						control.getBoundingClientRect();
					return { left, right, height, width };
				}),
			);
		expect(title.right).toBeLessThanOrEqual(ja.left);
		expect(ja.right).toBeLessThanOrEqual(en.left);
		expect(en.right).toBeLessThanOrEqual(search.left);
		for (const link of [ja, en]) {
			expect(link.height).toBeCloseTo(44, 0);
			expect(link.width).toBeGreaterThanOrEqual(
				width < 360 ? 32 : width < 375 ? 38 : 44,
			);
		}
	}
	// The space above the painted label is also part of the link.
	await page.setViewportSize({ width: 320, height: 640 });
	await page
		.locator('.language-switch a[hreflang="ja"]')
		.click({ position: { x: 16, y: 2 } });
	await expect(page).toHaveURL("/");
});

test("the article starts immediately on load and staggers on Swup visits", async ({
	page,
}) => {
	test.skip(!hasPosts, "No published post.");
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto(articlePath);
	const wrapper = page.locator("#content-wrapper");
	const title = page.locator(
		"#post-container > :has(> h1[data-pagefind-meta])",
	);
	const body = page.locator("#post-container > .prose");
	for (const element of [wrapper, title, body]) {
		await expect(element).toHaveCSS("animation-name", "fade-in-up");
		await expect(element).toHaveCSS("animation-delay", "0s");
		await expect(element).toHaveCSS("animation-duration", "0.3s");
	}

	await page.goto("/");
	await waitForSwup(page);
	const cards = page.locator("main .card-base.onload-animation");
	await expect(cards.first()).toHaveCSS("animation-delay", "0s");
	const multiple = (await cards.count()) > 1;
	if (multiple) {
		await expect(cards.nth(1)).toHaveCSS("animation-delay", "0.02s");
	}

	await followSwupLink(cards.first().locator('a[href^="/posts/"]').first());
	await expect(wrapper).toHaveCSS("animation-delay", "0s");
	await expect(title).toHaveCSS("animation-delay", "0.05s");
	if (multiple) {
		await followSwupLink(page.locator('#navbar a[href="/"]').first());
		await expect(cards.nth(1)).toHaveCSS("animation-delay", "0.05s");
	}
});

test("reduced motion shows the article and initializes the table of contents without animation", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1600, height: 840 });
	await page.goto(markdownPath);
	for (const selector of [
		"#navbar",
		"#sidebar",
		"#content-wrapper",
		".prose",
	]) {
		const element = page.locator(selector);
		await expect(element).toHaveCSS("animation-name", "none");
		await expect(element).toHaveCSS("opacity", "1");
	}
	await expect(page.locator("#main-grid")).toHaveCSS(
		"transition-duration",
		"0s",
	);
	await expect(page.locator("#toc-inner-wrapper")).toHaveCSS(
		"scroll-behavior",
		"auto",
	);
	if (hello) {
		await expect(page.locator("#toc a").first()).toHaveClass(/\bvisible\b/);
		await expect(page.locator("#active-indicator")).toHaveCSS("opacity", "1");
	} else {
		await expect(page.locator("#toc a")).toHaveCount(0);
	}

	await page.emulateMedia({ reducedMotion: "no-preference" });
	await expect(page.locator(hello ? ".prose" : "#content-wrapper")).toHaveCSS(
		"animation-name",
		"fade-in-up",
	);
	await expect(page.locator("#main-grid")).not.toHaveCSS(
		"transition-duration",
		"0s",
	);
	await expect(page.locator("#toc-inner-wrapper")).toHaveCSS(
		"scroll-behavior",
		"smooth",
	);
});

test("the table of contents initializes if the entrance animation is cancelled", async ({
	page,
}) => {
	test.skip(!firstPost?.ja?.heading, "No published post with a heading.");
	await page.setViewportSize({ width: 1600, height: 840 });
	await page.emulateMedia({ reducedMotion: "no-preference" });
	// Hold the entrance animation until the preference changes, even on slow CI.
	await page.addInitScript(() => {
		document.addEventListener("DOMContentLoaded", () => {
			const article = document.querySelector<HTMLElement>(
				"#post-container .prose",
			);
			if (article) article.style.animationPlayState = "paused";
		});
	});
	await page.goto(articlePath);
	await page.waitForFunction(() => !!customElements.get("table-of-contents"));
	await expect(page.locator(".prose")).toHaveCSS(
		"animation-play-state",
		"paused",
	);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expect(page.locator(".prose")).toHaveCSS("opacity", "1");
	await expect(page.locator("#toc a").first()).toHaveClass(/\bvisible\b/);
});

test("the lightbox restores motion when the preference changes", async ({
	page,
}) => {
	await page.addInitScript(() => {
		document.addEventListener("DOMContentLoaded", () => {
			const image = new Image(120, 80);
			image.alt = "Lightbox sample";
			image.src =
				"data:image/svg+xml," +
				encodeURIComponent(
					'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="gray"/></svg>',
				);
			document.querySelector(".custom-md")?.append(image);
		});
	});
	await page.goto(markdownPath);
	await waitForSwup(page);
	const image = page.getByRole("img", { name: "Lightbox sample" });
	const lightbox = page.locator(".pswp");
	await image.click();
	await expect(lightbox).toHaveCSS("--pswp-transition-duration", "0ms");
	await expect(lightbox.locator(".pswp__preloader .pswp__icn")).toHaveCSS(
		"animation-name",
		"none",
	);
	await page.keyboard.press("Escape");
	await expect(lightbox).toHaveCount(0);

	await page.emulateMedia({ reducedMotion: "no-preference" });
	await image.click();
	await expect(lightbox).toHaveClass(/pswp--ui-visible/);
	await expect(lightbox).not.toHaveCSS("--pswp-transition-duration", "0ms");
});

test("a motion change during a Swup request cancels the pending smooth scroll", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto("/privacy/");
	await waitForSwup(page);
	await page.route("**/about/", async (route) => {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await route.continue();
	});
	const positions = await page.evaluateHandle(() => {
		const values: number[] = [];
		document.addEventListener(
			"swup:content:scroll",
			() => {
				requestAnimationFrame(() => values.push(scrollY));
			},
			{ once: true },
		);
		return values;
	});
	await page.evaluate(() =>
		window.scrollTo({ top: 1200, behavior: "instant" }),
	);
	await page.locator('#navbar a[aria-label="About"]').dispatchEvent("click");
	await expect.poll(() => positions.jsonValue()).toEqual([0]);
	await expect(page.locator("#page-height-extend")).toBeHidden();
});

test("back to top follows motion preferences and restarts keyboard navigation", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1600, height: 840 });
	await page.goto("/privacy/");
	const button = page.locator("#back-to-top-btn button");
	const positions = await page.evaluateHandle(() => {
		const values: number[] = [];
		// Observe the position immediately after the button's own click handler.
		document
			.getElementById("back-to-top-btn")
			?.addEventListener("click", () => values.push(scrollY));
		return values;
	});
	for (const preference of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion: preference });
		await page.evaluate(() =>
			window.scrollTo({ top: 1200, behavior: "instant" }),
		);
		await expect(button).toBeVisible();
		await button.press("Enter");
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		await expect(button).toBeHidden();
		await page.keyboard.press(tabKey(page));
		await expect(page.locator("#skip-to-content")).toBeFocused();
	}
	const [normal, reduced] = await positions.jsonValue();
	expect(normal).toBeGreaterThan(0);
	expect(reduced).toBe(0);
});

test("Tab skips the controls of closed float panels", async ({ page }) => {
	// A closed panel only fades out, and neither opacity nor pointer-events
	// takes its links and inputs out of the Tab order. Walk the Tab order from
	// the top of the page past the navbar and check that focus never enters a
	// closed panel. The light/dark panel opens when focus reaches its switch.
	for (const [width, height] of [
		[390, 844],
		[1280, 720],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto("/", { waitUntil: "load" });
		await expect(page.locator("#scheme-switch")).toBeVisible();
		await expect(page.locator("#display-setting")).toHaveCount(1);
		await expect(page.locator("#search-panel")).toHaveCount(1);
		await page.keyboard.press(tabKey(page));
		await expect(page.locator("#skip-to-content")).toBeFocused();

		const stops: {
			name: string;
			inClosedPanel: boolean;
			inThemePanel: boolean;
			inNavbar: boolean;
		}[] = [];
		for (let i = 0; i < 30; i++) {
			await page.keyboard.press(tabKey(page));
			const stop = await page.evaluate(() => {
				const active = document.activeElement;
				if (!active || active === document.body) return null;
				return {
					name:
						active.getAttribute("aria-label") ||
						active.id ||
						active.textContent?.trim().slice(0, 40) ||
						active.tagName,
					inClosedPanel: Boolean(active.closest(".float-panel-closed")),
					inThemePanel: Boolean(active.closest("#light-dark-panel")),
					inNavbar: Boolean(active.closest("#navbar")),
				};
			});
			if (stop) stops.push(stop);
			if (stop && !stop.inNavbar) break;
		}
		expect(
			stops.filter((stop) => stop.inClosedPanel).map((stop) => stop.name),
			`${width}x${height}`,
		).toEqual([]);
		// The walk went through the navbar and reached the page content after it
		expect(stops.map((stop) => stop.name)).toContain("表示テーマ");
		expect(stops.at(-1)?.inNavbar, `${width}x${height}`).toBe(false);
		// From lg the theme panel is the only way to pick light, dark, or system
		// by keyboard, so the walk must open it and visit its three buttons
		if (width >= 1024) {
			expect(stops.filter((stop) => stop.inThemePanel)).toHaveLength(3);
		}
	}
});

test("mobile navbar panels share disclosure state and return focus on Escape", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto("/en/");
	const search = page.locator("#search-switch");
	const settings = page.locator("#display-settings-switch");
	const menu = page.locator("#nav-menu-switch");
	const theme = page.locator("#scheme-switch");
	await expect(theme).not.toHaveAttribute("aria-expanded");
	for (const [button, id] of [
		[search, "search-panel"],
		[settings, "display-setting"],
		[menu, "nav-menu-panel"],
	] as const) {
		await expect(button).toHaveAttribute("aria-controls", id);
		await expect(button).toHaveAttribute("aria-expanded", "false");
		await button.click();
		const panel = page.locator(`#${id}`);
		await expect(panel).toBeInViewport({ ratio: 1 });
		await expect(panel).toHaveJSProperty("inert", false);
		await expect(button).toHaveAttribute("aria-expanded", "true");
		await expect(page.locator('#navbar [aria-expanded="true"]')).toHaveCount(1);
	}
	await page.locator("#nav-menu-panel a").first().press("Escape");
	await expect(menu).toBeFocused();
	await expect(menu).toHaveAttribute("aria-expanded", "false");
	await search.click();
	const input = page.locator("#site-search-mobile");
	await input.fill("text");
	await input.press("Escape");
	await expect(input).toHaveValue("");
	await expect(search).toHaveAttribute("aria-expanded", "true");
	await input.press("Escape");
	await expect(search).toBeFocused();
	await expect(search).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator("#search-panel")).toHaveJSProperty("inert", true);
});

test("display settings take the next Tab and become inert before fading out", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.goto("/");
	const settings = page.locator("#display-settings-switch");
	const panel = page.locator("#display-setting");
	const theme = page.locator("#scheme-switch");
	await expect(page.locator("#colorSlider")).toBeAttached();
	await settings.press("Enter");
	await page.keyboard.press(tabKey(page));
	await expect(page.locator("#colorSlider")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(settings).toBeFocused();
	await expect(panel).toHaveJSProperty("inert", true);
	await page.keyboard.press(tabKey(page));
	await expect(theme).toBeFocused();
	await expect(theme).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator("#light-dark-panel")).toHaveJSProperty(
		"inert",
		false,
	);
	await theme.press("Escape");
	await expect(theme).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator("#light-dark-panel")).toHaveJSProperty(
		"inert",
		true,
	);
	await settings.press("Enter");
	const outside = page.locator('main .content-tabs a[href="/bits/"]');
	await outside.focus();
	await expect(settings).toHaveAttribute("aria-expanded", "false");
	await page.keyboard.press("Escape");
	await expect(outside).toBeFocused();
});

test("float panels close when a link inside them is followed", async ({
	page,
	browserName,
}) => {
	// The navbar sits outside the Swup containers and survives each visit, and a
	// click inside a panel does not count as a click outside it
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/", { waitUntil: "load" });
	await waitForSwup(page);
	await markDocument(page);

	// A link to the current page only scrolls, so Swup starts no visit. Chosen
	// by keyboard, the link would keep focus while it hides, so focus goes back
	// to the menu button
	const menuSwitch = page.locator("#nav-menu-switch");
	const menuPanel = page.locator("#nav-menu-panel");
	const menuHome = menuPanel.locator('a[href="/"]');
	await menuSwitch.click();
	await expect(menuHome).toBeVisible();
	await menuHome.focus();
	await page.keyboard.press("Enter");
	await expect(menuPanel).toHaveClass(/float-panel-closed/);
	await expect(menuHome).toBeHidden();
	await expect(menuSwitch).toBeFocused();
	expect(new URL(page.url()).pathname).toBe("/");

	// Opening the feed in a new tab doesn't trigger a Swup visit either.
	// A pointer click doesn't focus links in WebKit. Use Enter there to
	// exercise focus restoration, and retain the Chromium click check.
	await menuSwitch.click();
	const rss = menuPanel.getByRole("link", { name: "RSS で購読" });
	const [feed] = await Promise.all([
		page.waitForEvent("popup"),
		browserName === "webkit" ? rss.press("Enter") : rss.click(),
	]);
	await expect(feed).toHaveURL(new URL("/rss.xml", page.url()).href);
	await feed.close();
	await expect(menuPanel).toBeHidden();
	await expect(menuSwitch).toBeFocused();

	const menuArchive = menuPanel.locator('a[href="/archive/"]');
	await page.locator("#nav-menu-switch").click();
	await expect(menuArchive).toBeVisible();
	await followSwupLink(menuArchive);
	await expect(page).toHaveURL("/archive/");
	await expect(menuPanel).toHaveClass(/float-panel-closed/);
	await expect(menuArchive).toBeHidden();

	// A search still pending when the visit starts must not reopen the panel.
	await page.setViewportSize({ width: 1280, height: 720 });
	const searchInput = page.locator("#site-search-desktop");
	const searchPanel = page.locator("#search-panel");
	const result = searchPanel.locator(`a[href="${markdownPath}"]`);
	await searchInput.fill(searchQuery);
	await expect(result).toBeVisible();
	const release = await startPendingSearch(page);
	await followSwupLink(result);
	await expect(page).toHaveURL(markdownPath);
	await expect(searchPanel).toHaveClass(/float-panel-closed/);
	await release();
	await expect(searchPanel).toHaveClass(/float-panel-closed/);
	await expect(result).toBeHidden();
	// A closed panel can still contain a stale result after navigation.
	await expect(searchPanel.locator('a[href="/delayed-result/"]')).toHaveCount(
		0,
	);

	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
});

test("the theme color reset button shows only after the hue changes and hands focus to the slider", async ({
	page,
}) => {
	await page.goto("/", { waitUntil: "load" });
	const defaultHue = await page
		.locator("#config-carrier")
		.getAttribute("data-hue");
	if (!defaultHue) throw new Error("#config-carrier has no data-hue");
	await page.locator("#display-settings-switch").click();
	const reset = page.locator(
		'#display-setting button[aria-label="既定の色に戻す"]',
	);
	const slider = page.locator("#colorSlider");
	await expect(slider).toBeVisible();

	// At the default hue the button would do nothing, so it is neither shown
	// nor a Tab stop
	await expect(reset).toBeHidden();
	await slider.fill(defaultHue === "100" ? "200" : "100");
	await expect(reset).toBeVisible();

	// Resetting hides the button under the keyboard user's focus, so focus moves
	// on to the slider instead of falling back to the page
	await reset.focus();
	await page.keyboard.press("Enter");
	await expect(slider).toHaveValue(defaultHue);
	await expect(reset).toBeHidden();
	await expect(slider).toBeFocused();
});

test("custom 404 returns not found, omits canonical metadata, and restores it on recovery", async ({
	page,
}) => {
	const response = await page.goto("/missing-page/", { waitUntil: "load" });
	expect(response?.status()).toBe(404);

	await expect(
		page.getByRole("heading", {
			level: 1,
			name: "ページが見つかりません",
		}),
	).toBeVisible();
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
		"content",
		"noindex",
	);
	await expect(page.locator('head link[rel="canonical"]')).toHaveCount(0);
	await expect(page.locator('head meta[property="og:url"]')).toHaveCount(0);
	await expect(
		page.locator(
			'head meta[property="twitter:url"], head meta[name="twitter:url"]',
		),
	).toHaveCount(0);

	const homeLink = page.getByRole("link", { name: "ホームへ戻る" });
	await expect(homeLink).toHaveAttribute("href", "/");
	await expect(page.getByRole("link", { name: "記事を探す" })).toHaveAttribute(
		"href",
		"/archive/",
	);

	// Swup の head 更新により、404 から回復リンクで戻ると canonical 類が復元され noindex は外れる
	await markDocument(page);
	await waitForSwup(page);
	await Promise.all([
		page.waitForURL((url) => url.pathname === "/"),
		homeLink.click(),
	]);
	await expectIndexable(page, "/");
	await expect(
		page.locator('head meta[property="twitter:url"]'),
	).toHaveAttribute("content", `${SITE_ORIGIN}/`);
	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
});

async function readJsonLd(page: Page) {
	const script = page.locator('script[type="application/ld+json"]');
	await expect(script).toHaveCount(1);
	const data = JSON.parse((await script.textContent()) ?? "");
	expect(data["@context"]).toBe("https://schema.org");
	return data;
}

test("home names the author in its metadata and profile link at 320px", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto("/", { waitUntil: "load" });
	const title = "necofuryai.dev - ねこふりゃいの技術ブログ";
	await expect(page).toHaveTitle(title);
	const description =
		(await page
			.locator('head meta[name="description"]')
			.getAttribute("content")) ?? "";
	expect(description).toContain("necofuryai（ねこふりゃい）");
	for (const [key, content] of Object.entries({ title, description })) {
		await expect(
			page.locator(`head meta[property="og:${key}"]`),
		).toHaveAttribute("content", content);
		await expect(
			page.locator(`head meta[name="twitter:${key}"]`),
		).toHaveAttribute("content", content);
	}
	const profile = page.locator('#sidebar a[href="/about/"]');
	await expect(profile).toHaveAccessibleName("necofuryai ねこふりゃい");
	await expect(profile).toHaveText("necofuryai ねこふりゃい", {
		useInnerText: true,
	});
	// The last row of post metadata can leave the profile at a fractional
	// viewport edge. Center it before checking the full link is visible.
	await profile.evaluate((link) =>
		link.scrollIntoView({ block: "center", behavior: "instant" }),
	);
	await expect(profile).toBeInViewport({ ratio: 1 });
});

test("post page renders a single title, links its author and emits no empty hash links", async ({
	page,
}) => {
	test.skip(!hasPosts, "No published post to inspect.");
	await page.goto(articlePath, { waitUntil: "load" });
	await expect(page.locator("main h1")).toHaveCount(1);
	await expect(page.locator("#post-container h1")).toHaveText(
		firstPost?.ja?.title ?? "",
	);
	const permalink = page.locator(".license-container a").first();
	await expect(permalink).toContainText(firstPost?.ja?.title ?? "");
	await expect(permalink).toHaveAttribute(
		"href",
		new URL(articlePath, SITE_ORIGIN).href,
	);
	const author = page.locator('.license-container a[rel~="author"]');
	await expect(author).toHaveAttribute("href", "/about/");
	await expect(author).toContainText(AUTHOR.name);
	expect(await readJsonLd(page)).toMatchObject({
		"@type": "BlogPosting",
		author: AUTHOR,
	});
	// #post-container と前後記事ページャの両方を含む main 全体で空の href="#" を出さない
	await expect(page.locator('main a[href="#"]')).toHaveCount(0);
});

test("post actions invoke native sharing directly after Swup navigation", async ({
	page,
}) => {
	test.skip(!hasPosts, "No published post to share.");
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "canShare", { value: undefined });
		let calls = 0;
		Object.defineProperty(navigator, "share", {
			value: async (data: ShareData) => {
				document.documentElement.dataset.shared = JSON.stringify({
					calls: ++calls,
					data,
				});
			},
		});
	});
	await page.goto("/");
	await waitForSwup(page);
	await markDocument(page);
	const article = page.locator('main a[href^="/posts/"]').first();
	const canonical = new URL(
		(await article.getAttribute("href")) ?? "",
		SITE_ORIGIN,
	).href;
	await article.click();
	const actions = page.locator("#post-container .post-actions");
	const edit = actions.getByRole("link", { name: "GitHub で修正を提案する" });
	await expect(edit).toHaveAccessibleName(
		/^GitHub で修正を提案する 日本語の原稿 .*\.mdx?$/,
	);
	await expect(edit).toHaveAttribute("target", "_blank");
	await expect(edit).toHaveAttribute("rel", "noopener noreferrer");
	await expect(
		actions.getByRole("link", { name: /Google で.*お気に入りに追加/ }),
	).toBeVisible();
	const title = await page.locator("#post-container h1").innerText();
	const trigger = actions.getByRole("button", { name: "共有" });
	await expect(trigger).not.toHaveAttribute("aria-haspopup");
	await trigger.press("Enter");
	await expect(page.locator("html")).toHaveAttribute(
		"data-shared",
		JSON.stringify({
			calls: 1,
			data: { title, text: `${title}\n${canonical}` },
		}),
	);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
});

test("post actions keep Share on cancellation and offer copying and a retry on failure", async ({
	page,
}) => {
	if (!firstPost?.ja) return test.skip(true, "No published post to share.");
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.addInitScript(() => {
		let calls = 0;
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (url: string) => {
					document.documentElement.dataset.attempted = url;
					throw new DOMException("Blocked", "NotAllowedError");
				},
			},
		});
		Object.defineProperty(navigator, "canShare", { value: () => true });
		Object.defineProperty(navigator, "share", {
			value: async (data: ShareData) => {
				document.documentElement.dataset.shared = JSON.stringify(data);
				if (++calls === 1) throw new DOMException("Cancelled", "AbortError");
				if (calls === 2) throw new DOMException("Blocked", "NotAllowedError");
			},
		});
	});
	await page.goto(`/en${articlePath}?ref=test#section`);
	const actions = page.locator("#post-container .post-actions");
	const share = actions.getByRole("button", { name: "Share" });
	const copy = actions.getByRole("button", { name: "Copy URL" });
	const status = actions.getByRole("status");
	await expect(share).toBeVisible();
	await expect(
		actions.getByRole("link", { name: "Suggest an edit on GitHub" }),
	).toBeVisible();
	await expect(
		actions.getByRole("link", { name: "Add to favorites on Google" }),
	).toBeVisible();
	const [edit, trigger, favorites] = await actions
		.locator("a:visible, button:visible")
		.evaluateAll((elements) =>
			elements.map((element) => element.getBoundingClientRect().toJSON()),
		);
	expect(edit.bottom).toBeLessThan(trigger.top);
	expect(trigger.top).toBe(favorites.top);
	expect(trigger.right).toBeLessThan(favorites.left);
	expect(favorites.right).toBeLessThanOrEqual(edit.right);
	for (const box of [edit, trigger, favorites])
		expect(box.height).toBeGreaterThanOrEqual(44);

	const title = (firstPost.en ?? firstPost.ja).title;
	const url = postUrl(firstPost.slug, firstPost.en ? "en" : "ja").href;
	await share.click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-shared",
		JSON.stringify({ title, text: `${title}\n${url}` }),
	);
	await expect(share).toBeVisible();
	await expect(actions.getByRole("link")).toHaveCount(2);
	await expect(copy).toBeHidden();
	await expect(status).toBeEmpty();
	await share.press("Enter");
	await expect(share).toBeFocused();
	await expect(copy).toBeVisible();
	await expect(status).toContainText("Couldn’t share");
	await expect(page.locator("html")).not.toHaveAttribute("data-attempted");
	await expect(actions.getByRole("link", { name: "Share on X" })).toBeVisible();
	await expect(
		actions.getByRole("link", { name: "Hatena Bookmark" }),
	).toBeVisible();
	await copy.press("Enter");
	await expect(page.locator("html")).toHaveAttribute("data-attempted", url);
	await expect(status).toHaveText("Select and copy the URL manually.");
	const input = actions.getByRole("textbox", { name: "Article URL" });
	await expect(input).toHaveValue(url);
	await expect(input).toHaveJSProperty("readOnly", true);
	await expect(input).toBeFocused();
	expect(
		await input.evaluate((el: HTMLInputElement) => [
			el.selectionStart,
			el.selectionEnd,
		]),
	).toEqual([0, url.length]);
	expect(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
	await share.press("Enter");
	await expect(actions.getByRole("link")).toHaveCount(2);
	await expect(copy).toBeHidden();
	await expect(input).toBeHidden();
	await expect(status).toBeEmpty();
	await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("post actions offer direct links and manual copying without share or clipboard support", async ({
	page,
}) => {
	test.skip(!hasPosts, "No published post to share.");
	await page.setViewportSize({ width: 320, height: 640 });
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "canShare", { value: () => false });
		Object.defineProperty(navigator, "clipboard", { value: undefined });
		Object.defineProperty(navigator, "share", {
			value: async () => {
				document.documentElement.dataset.shared = "unexpected";
			},
		});
	});
	await page.goto(articlePath);
	const actions = page.locator("#post-container .post-actions");
	await expect(actions.getByRole("link", { name: "X で共有" })).toBeVisible();
	await expect(
		actions.getByRole("link", { name: "はてなブックマーク" }),
	).toBeVisible();
	await expect(actions.getByRole("button", { name: "共有" })).toBeHidden();
	await actions.getByRole("button", { name: "URLをコピー" }).click();
	const input = actions.getByRole("textbox", { name: "記事のURL" });
	await expect(input).toHaveValue(new URL(articlePath, SITE_ORIGIN).href);
	await expect(input).toBeFocused();
	await expect(input).toHaveAccessibleDescription(
		"URLを選択してコピーしてください。",
	);
	await expect(page.locator("html")).not.toHaveAttribute("data-shared");
	expect(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
});

test("post actions copy only the canonical URL, including on English fallback pages", async ({
	page,
}) => {
	const post = posts.find((item) => item.ja && !item.en) ?? firstPost;
	if (!post) return test.skip(true, "No published post to share.");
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
	for (const locale of ["ja", "en"] as const) {
		const path = postUrl(post.slug, locale).pathname;
		await page.goto(`${path}?ref=test#section`);
		const actions = page.locator("#post-container .post-actions");
		const copy = actions.getByRole("button", {
			name: locale === "ja" ? "URLをコピー" : "Copy URL",
		});
		await copy.press("Enter");
		await expect(page.locator("html")).toHaveAttribute(
			"data-copied",
			postUrl(post.slug, post.en ? locale : "ja").href,
		);
		await expect(actions.getByRole("status")).toHaveText(
			locale === "ja" ? "URLをコピーしました。" : "URL copied.",
		);
		await expect(copy).toBeFocused();
		await expect(actions.getByRole("textbox")).toHaveCount(0);
	}
});

test("archive filters posts by tag after hydration", async ({ page }) => {
	const links = page.locator('main astro-island a[href^="/posts/"]');
	const tagged = posts.find((post) => post.ja?.tags.length);
	if (tagged?.ja) {
		const tag = tagged.ja.tags[0];
		await page.goto(`/archive/?tag=${encodeURIComponent(tag)}`, {
			waitUntil: "load",
		});
		const matches = posts.filter((post) => post.ja?.tags.includes(tag));
		await expect(links).toHaveCount(matches.length);
		const href = decodeURI(postUrl(tagged.slug, "ja").pathname);
		const article = page.locator(`main a[href=${JSON.stringify(href)}]`);
		await expect(article).toBeVisible();
		const date = tagged.ja.published.toISOString().slice(5, 10);
		await expect(article).toContainText(date);
		await expect(article).toHaveAccessibleName(
			[date, tagged.ja.title, ...tagged.ja.tags.map((t) => `#${t}`)].join(" "),
		);
	}
	await page.goto("/archive/?tag=__nonexistent__", { waitUntil: "load" });
	await expectIndexable(page, "/archive/");
	await expect(links).toHaveCount(0);
});

test("archive and privacy pages provide distinct meta descriptions", async ({
	page,
}) => {
	for (const path of ["/archive/", "/privacy/"]) {
		await page.goto(path, { waitUntil: "load" });
		const title = await page.title();
		const heading = (
			await page.locator("main h1").evaluate((el) => {
				const clone = el.cloneNode(true) as Element;
				for (const anchor of clone.querySelectorAll(".anchor")) {
					anchor.remove();
				}
				return clone.textContent ?? "";
			})
		).trim();
		const description = (
			(await page
				.locator('head meta[name="description"]')
				.getAttribute("content")) ?? ""
		).trim();
		expect(description.length, path).toBeGreaterThan(0);
		expect(
			description,
			`${path}: description must differ from <title>`,
		).not.toBe(title);
		expect(
			description,
			`${path}: description must differ from bare heading`,
		).not.toBe(heading);
		await expect(
			page.locator('head meta[property="og:description"]'),
		).toHaveAttribute("content", description);
	}
});

test("Escape closes the theme panel from every button and returns focus to the switch", async ({
	page,
}) => {
	for (const [path, name] of [
		["/", "表示テーマ"],
		["/en/", "Light/Dark Mode"],
	]) {
		await page.goto(path);
		const group = page.getByRole("group", { name });
		const toggle = group.getByRole("button", { name });
		const panel = group.locator("#light-dark-panel");
		const buttons = group.getByRole("button");
		for (let i = 0; i < 4; i++) {
			// The panel opens only when focus enters from outside the group.
			await page.locator("#navbar a").first().focus();
			await toggle.focus();
			await expect(buttons).toHaveCount(4);
			await buttons.nth(i).press("Escape");
			await expect(toggle).toBeFocused();
			await expect(panel).toBeHidden();
		}
	}
});

test("theme switch enables dark mode and persists it", async ({ page }) => {
	await page.addInitScript(() => {
		if (localStorage.getItem("theme") === null) {
			localStorage.setItem("theme", "light");
		}
	});
	await page.goto("/", { waitUntil: "load" });
	// ネイティブの button ロール。以前は role="menuitem" が付いていたが、
	// 親に role="menu" が必要になり (menu の子は menuitem 系のみ許される)、
	// パネル内のテーマ選択ボタンが不正な子として aria-required-children に落ちていた。
	const switchButton = page.getByRole("button", {
		name: "表示テーマ",
	});
	await expect(switchButton).toHaveCount(1);
	await expect(switchButton).toBeVisible();

	await switchButton.click();
	expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");
	await expect(page.locator("html")).toHaveClass(/dark/);

	await page.reload({ waitUntil: "load" });
	expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");
	await expect(page.locator("html")).toHaveClass(/dark/);
});

test("about page exposes the profile and experience timeline", async ({
	page,
}) => {
	await page.goto("/en/about/", { waitUntil: "load" });
	const intro = page
		.locator("main p")
		.filter({ hasText: "a software engineer with" });
	await expect(intro).toHaveCount(1);
	await expect(intro).toContainText("necofuryai (ねこふりゃい)");
	await expect(intro.locator('[lang="ja"]')).toHaveText(AUTHOR.alternateName);
	await expect(
		page.getByRole("heading", { level: 2, name: "Experience" }),
	).toBeVisible();
	const experienceItems = page.locator(
		'section[aria-labelledby="experience-heading"] > ol > li',
	);
	await expect(experienceItems).toHaveCount(6);
	await expect(experienceItems.filter({ hasText: "–Now" })).toHaveCount(1);
	await expect(experienceItems.first()).toContainText("2026–Now");
	await expect(experienceItems.first().getByRole("heading")).toHaveText(
		"Software Engineer, B2B Support Systems",
	);
	await expect(experienceItems.first()).toContainText(
		/TypeScript.*Hono.*Next\.js/,
	);
	await expect(
		experienceItems.filter({ hasText: "Cloud Infrastructure & CI/CD Lead" }),
	).toContainText("2025–2026");
});

test("about separates personal projects from employment and links only the public repositories", async ({
	page,
}) => {
	await page.goto("/en/about/", { waitUntil: "load" });
	await expect(page.locator("main h2")).toHaveText([
		"Experience",
		"Personal Projects",
		"Open Source",
	]);
	const section = page.getByRole("region", { name: "Personal Projects" });
	const cards = section.locator(":scope > ul > li");
	await expect(cards.locator("h3")).toHaveText([
		"iOS Productivity App",
		"depatrol",
		"Genko",
	]);
	await expect(cards.first().locator("a")).toHaveCount(0);
	await expect(section.getByRole("link")).toHaveCount(2);
	await expect(section.getByRole("link", { name: "depatrol" })).toHaveAttribute(
		"href",
		"https://github.com/necofuryai/depatrol",
	);
	await expect(section.getByRole("link", { name: "Genko" })).toHaveAttribute(
		"href",
		"https://github.com/necofuryai/genko-zed",
	);
	await expect(section).not.toContainText(/\d{4}–Now/);
	for (const card of await cards.all()) {
		const tags = card.getByRole("list", { name: "Technologies" });
		await expect(tags.getByRole("listitem").first()).toBeVisible();
	}
});

async function expectContributionLinks(section: Locator, locale: "ja" | "en") {
	const entries = section.locator(":scope > ol > li");
	for (const [index, { status }] of openSourceContributions.entries()) {
		const release = entries.nth(index).locator(":scope > p:has(a)");
		if (status.state !== "released") {
			await expect(release).toHaveCount(0);
			continue;
		}
		await expect(release).toHaveText(
			locale === "ja"
				? `${status.version} でリリースされました。`
				: `Released in ${status.version}.`,
		);
		const link = release.getByRole("link");
		await expect(link).toHaveText(status.version);
		await expect(link).toHaveAttribute("href", status.url);
	}

	for (const [project, path, label] of [
		["Cloudflare Skills", "cloudflare/skills/pull/254", "v1.0.3"],
		["Biome", "biomejs/biome/releases/tag/@biomejs%2Fbiome@2.6.12", "v2.6.12"],
		["Biome", "biomejs/biome/issues/11872", "Issue #11872"],
		[
			"mise",
			"jdx/mise/pull/13424",
			locale === "ja" ? "メンテナーの PR #13424" : "Maintainer’s PR #13424",
		],
		[
			"Claude Code Action",
			"anthropics/claude-code-action/pull/1259",
			locale === "ja" ? "元の PR #1259" : "Original PR #1259",
		],
		[
			"Claude Code Action",
			"anthropics/claude-code-action/issues/1252",
			"Issue #1252",
		],
	]) {
		const entry = entries.filter({ hasText: project });
		await expect(
			entry.getByRole("link", { name: label, exact: true }),
		).toHaveAttribute("href", `https://github.com/${path}`);
	}
}

test("about lists open source contributions without dates or review history", async ({
	page,
}) => {
	// The list is static HTML; the page must not call the GitHub API at runtime
	const githubApiRequests: string[] = [];
	page.on("request", (request) => {
		if (new URL(request.url()).hostname === "api.github.com") {
			githubApiRequests.push(request.url());
		}
	});
	await page.goto("/en/about/", { waitUntil: "load" });

	const section = page.locator(
		'section[aria-labelledby="open-source-heading"]',
	);
	await expect(
		section.getByRole("heading", { level: 2, name: "Open Source" }),
	).toBeVisible();
	await expect(section.locator("time")).toHaveCount(0);
	await expect(section).not.toContainText(
		/last checked|awaiting review|in review|previous submission|@[\w-]+/i,
	);

	const entries = section.locator(":scope > ol > li");
	await expect(entries).toHaveCount(openSourceContributions.length);
	// The status is a text label, with no decorative dot next to it.
	await expect(
		section.locator('[data-status] [aria-hidden="true"]'),
	).toHaveCount(0);
	for (const [index, item] of openSourceContributions.entries()) {
		const entry = entries.nth(index);
		await expect(entry.locator("div > p")).toHaveText(item.project);
		const link = entry.locator("h3 a");
		await expect(link).toHaveText(item.title.en);
		await expect(link).toHaveAttribute("href", item.url);
		const status = entry.locator("[data-status]");
		await expect(status).toHaveText(/^\s*(Released|Merged|Submitted)\s*$/);
		await expect(status).toHaveAttribute("data-status", item.status.state);
		expect((await status.textContent())?.trim().toLowerCase()).toBe(
			item.status.state,
		);
		// Astro keeps line breaks around inline elements, including release links.
		expect(await entry.innerText()).not.toMatch(/\s[.,;:](\s|$)/);
	}
	const action = entries.filter({ hasText: "Claude Code Action" });
	await expect(action).toContainText("another contributor’s fix");
	await expectContributionLinks(section, "en");

	await page.waitForLoadState("networkidle");
	expect(githubApiRequests).toEqual([]);
});

test("about keeps dates above roles and statuses beside projects at 320px", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto("/en/about/", { waitUntil: "load" });
	// The card clips overflow, so checking the document width would miss it.
	const overflow = await page
		.locator("main section > :is(ol, ul) > li")
		.evaluateAll((items) =>
			items
				.filter((item) => item.scrollWidth > item.clientWidth)
				.map((item) => item.querySelector("h3")?.textContent),
		);
	expect(overflow).toEqual([]);

	const bounds = (elements: Element[]) =>
		elements.map((element) => {
			const { top, bottom, left, right } = element.getBoundingClientRect();
			return { top, bottom, left, right };
		});
	const jobs = page.getByRole("region", { name: "Experience" });
	const [period, role] = await jobs
		.getByRole("listitem")
		.first()
		.locator(":scope > :first-child, h3")
		.evaluateAll(bounds);
	expect(period.bottom).toBeLessThanOrEqual(role.top + 0.5);

	const projects = page.getByRole("region", { name: "Open Source" });
	for (const entry of await projects.locator("ol > li").all()) {
		const [project, status] = await entry
			.locator("div > p, [data-status]")
			.evaluateAll(bounds);
		expect(status.left).toBeGreaterThan(project.right);
		expect(status.top).toBeLessThan(project.bottom);
		expect(status.bottom).toBeGreaterThan(project.top);
	}
});

// Resolves CSS color values in the page. A fresh probe per value: the site gives
// every span a color transition, so recoloring one probe would read back the
// previous color
function resolveColors(page: Page, values: readonly string[]) {
	return page.evaluate(
		(values) =>
			values.map((value) => {
				const probe = document.createElement("span");
				probe.style.transition = "none";
				probe.style.color = value;
				document.body.append(probe);
				const color = getComputedStyle(probe).color;
				probe.remove();
				return color;
			}),
		values,
	);
}

async function reloadInDarkMode(page: Page) {
	await page.evaluate(() => localStorage.setItem("theme", "dark"));
	await page.reload({ waitUntil: "load" });
	await expect(page.locator("html")).toHaveClass(/dark/);
}

test("about labels follow the theme and contribution links highlight on hover and keyboard focus", async ({
	page,
}) => {
	const checkTheme = async () => {
		const [bg, content, highlight, primaryText] = await resolveColors(page, [
			"var(--btn-regular-bg)",
			"var(--btn-content)",
			"var(--btn-plain-bg-hover)",
			"var(--primary-text)",
		]);
		const labels = page.locator(
			'main [data-status], main [aria-label="Technologies"] > li',
		);
		for (const label of await labels.all()) {
			await expect(label).toHaveCSS("background-color", bg);
			await expect(label).toHaveCSS("color", content);
		}

		const link = page
			.getByRole("region", { name: "Open Source" })
			.locator("h3 a")
			.first();
		// fade-in-up の開始前に hover すると、遅れてリンクが動いてポインターから外れる。
		await page.locator("#content-wrapper").evaluate(async (wrapper) => {
			await Promise.all(wrapper.getAnimations().map((a) => a.finished));
		});
		await link.hover();
		await expect(link).toHaveCSS("background-color", highlight);
		await page.mouse.move(0, 0);
		await expect(link).not.toHaveCSS("background-color", highlight);
		await link.press(tabKey(page));
		await page.keyboard.press(`Shift+${tabKey(page)}`);
		await expect(link).toBeFocused();
		await expect(link).toHaveCSS("background-color", highlight);
		await expect(link).toHaveCSS("color", primaryText);
		await expect(link).toHaveCSS("text-decoration-line", "underline");
	};

	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto("/en/about/", { waitUntil: "load" });
	await checkTheme();
	await reloadInDarkMode(page);
	await checkTheme();
});

test("profile, footer and article metadata use the readable secondary color", async ({
	page,
}) => {
	await page.goto(hasPosts ? articlePath : "/");
	const checkTheme = async () => {
		const [muted] = await resolveColors(page, ["var(--muted-text)"]);
		const credit = page.locator(`#sidebar a[href="${CREDIT_HREF}"]`);
		await expect(credit.locator("..")).toHaveCSS("color", muted);
		await expect(
			page.locator(".footer:visible").getByText(/All Rights Reserved/),
		).toHaveCSS("color", muted);
		if (hasPosts) {
			await expect(
				page.locator("#post-container [data-reading-extra] .text-sm").first(),
			).toHaveCSS("color", muted);
			await expect(
				page.locator('#post-container a[href*="/archive/"]').first(),
			).toHaveCSS("color", muted);
		}
	};
	await checkTheme();
	await reloadInDarkMode(page);
	await checkTheme();
});

test("Roboto and JetBrains Mono fetch extended subsets on demand", async ({
	page,
}) => {
	const subsets: string[] = [];
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (/\/(roboto-greek-ext|jetbrains-mono-cyrillic-ext)-/.test(path)) {
			subsets.push(path);
		}
	});
	await page.goto("/about/");
	await page.evaluate(() => document.fonts.ready);
	expect(subsets).toEqual([]);

	// Greek Extended (U+1F00) and Cyrillic Extended (U+04D8).
	for (const [font, text, name] of [
		["16px Roboto", "ἀ", "roboto-greek-ext"],
		['16px "JetBrains Mono Variable"', "Ә", "jetbrains-mono-cyrillic-ext"],
	]) {
		const loaded = await page.evaluate(
			async ([font, text]) => (await document.fonts.load(font, text)).length,
			[font, text],
		);
		expect(loaded, font).toBeGreaterThan(0);
		expect(subsets).toContainEqual(expect.stringContaining(`/_astro/${name}-`));
	}
});

test("links use the readable --primary-text color in both themes", async ({
	page,
}) => {
	// tests/unit/color-contrast.test.mjs checks the token values; this checks
	// that links are wired to the token rather than to the accent --primary
	const readColors = async () => {
		const [primaryText, primary] = await resolveColors(page, [
			"var(--primary-text)",
			"var(--primary)",
		]);
		const links = await page.evaluate(() =>
			[
				// Headings carry a hidden a.anchor first; check the visible body link
				".custom-md a:not(.anchor)",
				'a[href="/privacy/"]',
				'section[aria-labelledby="personal-projects-heading"] h3 a',
				'section[aria-labelledby="open-source-heading"] h3 a',
			].map((selector) => {
				const element = document.querySelector(selector);
				return element ? getComputedStyle(element).color : null;
			}),
		);
		return { primaryText, primary, links };
	};

	await page.goto("/about/", { waitUntil: "load" });
	const light = await readColors();
	expect(light.primaryText).not.toBe(light.primary);
	expect(light.links).toEqual([
		light.primaryText,
		light.primaryText,
		light.primaryText,
		light.primaryText,
	]);

	await reloadInDarkMode(page);
	const dark = await readColors();
	expect(dark.primaryText).toBe(dark.primary);
	expect(dark.links).toEqual([
		dark.primaryText,
		dark.primaryText,
		dark.primaryText,
		dark.primaryText,
	]);
});

test("landmarks and post headings follow the responsive layout in both languages", async ({
	page,
}) => {
	for (const en of [false, true]) {
		await page.goto(en ? "/en/" : "/");
		const banner = page.getByRole("banner");
		const menu = banner.getByRole("navigation", {
			name: en ? "Main menu" : "メインメニュー",
		});
		const sidebar = page.getByRole("complementary");
		const main = page.getByRole("main");
		const footer = page.getByRole("contentinfo");
		await expect(banner).toHaveCount(1);
		await expect(banner.locator("#banner-credit")).toBeAttached();
		await expect(sidebar).toHaveAttribute("id", "sidebar");
		await expect(page.locator(".footer")).toHaveCount(1);
		await expect(footer).toContainText("All Rights Reserved");
		if (hasPosts) {
			await expect(main.locator("h2 a[href*='/posts/']").first()).toBeVisible();
		}
		for (const width of [1280, 390]) {
			await page.setViewportSize({ width, height: 840 });
			if (width < 1024) {
				await expect(menu).toHaveCount(0);
				await page.locator("#nav-menu-switch").click();
			}
			await expect(menu.getByRole("link").first()).toBeVisible();
			if (width < 1024) await page.keyboard.press("Escape");
			const [content, side, credit] = await Promise.all(
				[main, sidebar, footer].map((el) =>
					el.evaluate((node) => {
						const { x, y, bottom, width } = node.getBoundingClientRect();
						return { x, y, bottom, width };
					}),
				),
			);
			expect(credit.x).toBeCloseTo(content.x);
			expect(credit.width).toBeCloseTo(content.width);
			expect(credit.y).toBeGreaterThanOrEqual(
				width < 1024 ? side.bottom : content.bottom,
			);
		}
	}
});

test("each sidebar category takes one keyboard stop and opens its archive", async ({
	page,
}) => {
	test.skip(!hasPosts, "No published post.");
	await page.goto("/");
	await waitForSwup(page);
	const categories = page.locator("#categories");
	const category = categories.getByRole("link").first();
	await expect(category).toHaveAccessibleName(/.+ [0-9]+ 件の投稿/);
	await expect(categories.locator("a button")).toHaveCount(0);
	await category.focus();
	await page.keyboard.press(tabKey(page));
	expect(await category.evaluate((el) => el.matches(":focus-within"))).toBe(
		false,
	);
	await page.keyboard.press(`Shift+${tabKey(page)}`);
	await expect(category).toBeFocused();
	await expect(category).toHaveCSS("outline-style", "solid");
	const href = await category.getAttribute("href");
	if (!href) throw new Error("Missing category URL");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(href);
	await expect(
		page.getByRole("region", { name: "絞り込み条件" }),
	).toBeVisible();
});

test("footer distinguishes the base theme, design inspiration and illustrator", async ({
	page,
}) => {
	for (const [path, width] of [
		["/en/", 1280],
		["/", 390],
		["/en/", 320],
	] as const) {
		await page.setViewportSize({ width, height: 720 });
		await page.goto(path, { waitUntil: "load" });
		const footer = page.locator(".footer:visible");
		const powered = footer.getByText("Powered by Astro & Fuwari", {
			exact: true,
		});
		const inspired = footer.getByText("Inspired by Firefly", { exact: true });
		const fuwari = powered.getByRole("link", { name: "Fuwari" });
		await expect(fuwari).toHaveAttribute(
			"href",
			"https://github.com/saicaca/fuwari",
		);
		const firefly = inspired.getByRole("link", { name: "Firefly" });
		await expect(firefly).toHaveAttribute(
			"href",
			"https://github.com/CuteLeaf/Firefly",
		);
		await expect(firefly).toHaveAttribute("rel", /\bnoopener\b/);
		const separator = footer.getByText("·", { exact: true });
		await expect(separator).toBeVisible({ visible: width === 1280 });
		const [base, inspiration, artist] = await Promise.all(
			[fuwari, firefly, footer.getByRole("link", { name: "こでびる" })].map(
				(credit) =>
					credit.evaluate((el) => {
						const { top, bottom } = el.getBoundingClientRect();
						return { top, bottom };
					}),
			),
		);
		if (width === 1280) expect(inspiration.top).toBe(base.top);
		else expect(inspiration.top).toBeGreaterThanOrEqual(base.bottom);
		expect(artist.top).toBeGreaterThanOrEqual(inspiration.bottom);
		const privacy = footer.getByRole("link", {
			name: /プライバシーポリシー|Privacy Policy/,
		});
		expect(await privacy.evaluate((el) => el.getClientRects().length)).toBe(1);
	}
});

test("footer and profile links inside text keep an underline in both themes", async ({
	page,
}) => {
	// The link text is close in lightness to the text around it, so the
	// underline is the cue besides color; the unit test checks its contrast
	const decorationsOf = (elements: Element[]) =>
		elements.map((element) => {
			const style = getComputedStyle(element);
			return `${style.textDecorationLine} ${style.textDecorationColor}`;
		});
	const expectUnderlined = async () => {
		const [underline] = await resolveColors(page, ["var(--link-underline)"]);
		const footer = await page
			.locator(".footer")
			.filter({ visible: true })
			.locator("a")
			.evaluateAll(decorationsOf);
		const profile = await page
			.locator(`#sidebar a[href="${CREDIT_HREF}"]`)
			.filter({ visible: true })
			.evaluateAll(decorationsOf);
		expect(footer.length).toBeGreaterThan(0);
		expect(footer).toEqual(footer.map(() => `underline ${underline}`));
		expect(profile).toEqual([`underline ${underline}`]);
	};

	await page.goto("/", { waitUntil: "load" });
	await expectUnderlined();
	await reloadInDarkMode(page);
	await expectUnderlined();
});

test("Markdown quotes and separators keep their styles in both themes", async ({
	page,
}) => {
	const checkQuote = async () => {
		const [bar, divider] = await resolveColors(page, [
			"var(--btn-regular-bg)",
			"var(--line-divider)",
		]);
		const styles = await page
			.locator("main .custom-md")
			.first()
			.evaluate((markdown) => {
				const quote = document.createElement("blockquote");
				const text = document.createElement("p");
				text.textContent = "Quoted text";
				quote.append(text);
				const rule = document.createElement("hr");
				markdown.append(quote, rule);
				return {
					bar: getComputedStyle(quote, "::before").backgroundColor,
					fontStyle: getComputedStyle(quote).fontStyle,
					// Tailwind Typography supplies the quote's indentation.
					indented: getComputedStyle(quote).paddingInlineStart !== "0px",
					open: getComputedStyle(text, "::before").content,
					close: getComputedStyle(text, "::after").content,
					divider: getComputedStyle(rule).borderTopColor,
					border: getComputedStyle(rule).borderTopStyle,
				};
			});
		expect(styles).toEqual({
			bar,
			fontStyle: "normal",
			indented: true,
			open: "none",
			close: "none",
			divider,
			border: "dashed",
		});
	};

	await page.goto("/");
	await waitForSwup(page);
	await followSwupLink(page.locator('#navbar a[aria-label="About"]'));
	await expect(page.locator("main .custom-md h1 .anchor")).toHaveCSS(
		"opacity",
		"0",
	);
	await checkQuote();
	await reloadInDarkMode(page);
	await checkQuote();
});

test("admonition titles, icons and side bars use their theme colors", async ({
	page,
}) => {
	// Only a draft post has admonitions, so build the markup that
	// rehype-component-admonition.mjs emits inside a rendered .custom-md
	const TYPES = ["tip", "note", "important", "warning", "caution"] as const;
	const readTitles = async () => {
		const tokens = await resolveColors(
			page,
			TYPES.flatMap((type) => [
				`var(--admonitions-text-${type})`,
				`var(--admonitions-color-${type})`,
			]),
		);
		const titles = await page.evaluate((types) => {
			const markdown = document.querySelector(".custom-md");
			if (!markdown) throw new Error("The page has no .custom-md");
			return types.map((type) => {
				const admonition = document.createElement("blockquote");
				admonition.className = `admonition bdm-${type}`;
				const title = document.createElement("span");
				title.className = "bdm-title";
				title.textContent = type.toUpperCase();
				admonition.append(title);
				markdown.append(admonition);
				return {
					text: getComputedStyle(title).color,
					icon: getComputedStyle(title, "::before").backgroundColor,
					bar: getComputedStyle(admonition, "::before").backgroundColor,
				};
			});
		}, TYPES);
		return TYPES.map((type, i) => ({
			type,
			token: tokens[2 * i],
			accent: tokens[2 * i + 1],
			...titles[i],
		}));
	};

	await page.goto("/about/", { waitUntil: "load" });
	for (const title of await readTitles()) {
		// The accent stays on the admonition's side bar.
		expect(title.token, title.type).not.toBe(title.accent);
		expect(title.bar, title.type).toBe(title.accent);
		expect([title.text, title.icon], title.type).toEqual([
			title.token,
			title.token,
		]);
	}

	await reloadInDarkMode(page);
	for (const title of await readTitles()) {
		expect(title.bar, title.type).toBe(title.accent);
		expect([title.text, title.icon, title.accent], title.type).toEqual([
			title.token,
			title.token,
			title.token,
		]);
	}
});

test.describe("playlist artwork", () => {
	test.use({ deviceScaleFactor: 2 });
	test("playlist covers match their mobile and desktop display sizes", async ({
		page,
	}) => {
		for (const [width, size] of [
			[390, 96],
			[1280, 160],
		]) {
			await page.setViewportSize({ width, height: 800 });
			await page.goto("/playlists/");
			const cover = page.locator(".am-header img").first();
			await cover.scrollIntoViewIfNeeded();
			await expect(cover).toHaveCSS("width", `${size}px`);
			await expect
				.poll(() => cover.evaluate((img: HTMLImageElement) => img.currentSrc))
				.toContain(`${size * 2}x${size * 2}`);
		}
	});
});

async function firstTrackList(page: Page) {
	const trackList = page.locator("main details").first();
	await expect(trackList).toBeVisible();
	return trackList;
}

async function verifyTrackListCollapse(page: Page) {
	const trackList = await firstTrackList(page);
	const summary = trackList.locator(":scope > summary");
	await expect(summary).toHaveCount(1);
	await summary.click();
	await expect(trackList).toHaveAttribute("open", "");

	const collapseButton = trackList.getByRole("button", {
		name: "曲一覧を折りたたむ",
	});
	await expect(collapseButton).toHaveCount(1);
	await expect(collapseButton).toBeVisible();
	await collapseButton.click();

	await expect(trackList).not.toHaveAttribute("open", "");
	await expect(summary).toBeFocused();
}

test("playlist track titles highlight on link hover and keyboard focus in both themes @playlist-detail", async ({
	page,
}) => {
	const checkHighlight = async () => {
		const list = await firstTrackList(page);
		await list.locator("summary").click();
		const row = list
			.locator("li:has([data-am-preview-url]):has(a[href])")
			.first();
		const preview = row.getByRole("button");
		const link = row.getByRole("link");
		const title = link.locator("[data-am-title]");
		const [primaryText] = await resolveColors(page, ["var(--primary-text)"]);
		const normal = await title.evaluate((el) => getComputedStyle(el).color);
		expect(normal).not.toBe(primaryText);

		await link.locator("[data-am-artist]").hover();
		await expect(title).toHaveCSS("color", primaryText);
		await preview.hover();
		await expect(title).toHaveCSS("color", normal);
		await preview.press(tabKey(page));
		await expect(link).toBeFocused();
		await expect(title).toHaveCSS("color", primaryText);
	};

	await page.goto("/playlists/", { waitUntil: "load" });
	await checkHighlight();
	await reloadInDarkMode(page);
	await checkHighlight();
});

function readPlaylists() {
	const directory = new URL("../../src/data/playlists/", import.meta.url);
	return readdirSync(directory)
		.filter((file) => file.endsWith(".json"))
		.map((file) => ({
			slug: file.slice(0, -5),
			playlist: JSON.parse(
				readFileSync(new URL(file, directory), "utf8"),
			) as PlaylistData,
		}))
		.sort((a, b) => a.playlist.order - b.playlist.order);
}

test("playlist shortcuts follow the current Replay files and keep the top five visible on mobile @playlist-detail", async ({
	page,
}) => {
	const lists = readPlaylists();
	await page.setViewportSize({ width: 320, height: 667 });
	await page.goto("/playlists/", { waitUntil: "load" });
	const shortcuts = page.getByRole("navigation", {
		name: "プレイリストを選ぶ",
	});
	expect(
		await shortcuts
			.locator("a")
			.evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
	).toEqual(lists.map(({ slug }) => `#${slug}`));
	const buttonRadius = await page
		.getByRole("link", { name: "Apple Music で聴く" })
		.first()
		.evaluate((link) => getComputedStyle(link).borderRadius);
	for (const shortcut of await shortcuts.locator("a").all()) {
		await expect(shortcut).toHaveAttribute("data-no-swup");
		await expect(shortcut).toHaveCSS("border-radius", buttonRadius);
		// The entry animation can round a 40px bounding box down to 39.99998px.
		const height = await shortcut.evaluate((link) =>
			Number.parseFloat(getComputedStyle(link).height),
		);
		expect(height).toBeGreaterThanOrEqual(40);
	}
	const replay = getThreeYearReplay(lists);
	const favorites = page.getByRole("region", {
		name: "3年連続でランクインした曲",
	});
	await expect(favorites).toHaveCount(replay ? 1 : 0);
	if (replay) {
		const tracks = favorites.getByRole("listitem");
		await expect(tracks).toHaveCount(replay.tracks.length);
		const { track, ranks } = replay.tracks[0];
		await expect(tracks.first()).toContainText(track.title);
		for (const [i, rank] of ranks.entries()) {
			await expect(tracks.first()).toContainText(
				`${replay.years[i]}年 ${rank}位`,
			);
		}
	}
	const first = await firstTrackList(page);
	await first.locator("summary").click();
	await shortcuts.getByRole("link").last().click();
	const last = lists[lists.length - 1];
	const section = page.locator(`#${last.slug}`);
	await expect(section.getByRole("heading")).toBeInViewport();
	await expect(section.getByRole("listitem")).toHaveCount(5);
	await expect(section.getByRole("listitem").last()).toBeInViewport();
	await expect(first).toHaveAttribute("open", "");
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
		320,
	);
});

// Use 30 seconds of silent 8-bit mono PCM for playback without the Apple CDN.
async function serveSilentPreview(page: Page) {
	const rate = 8000;
	const samples = rate * 30;
	const wav = Buffer.alloc(44 + samples, 128);
	wav.write("RIFF", 0);
	wav.writeUInt32LE(36 + samples, 4);
	wav.write("WAVEfmt ", 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(rate, 24);
	wav.writeUInt32LE(rate, 28);
	wav.writeUInt16LE(1, 32);
	wav.writeUInt16LE(8, 34);
	wav.write("data", 36);
	wav.writeUInt32LE(samples, 40);
	// WebKit can classify audio range requests as "other". Match the preview
	// URLs from the playlist data so unrelated remote requests stay blocked.
	const previews = new Set(
		readPlaylists().flatMap(({ playlist }) =>
			playlist.tracks.flatMap(({ previewUrl }) =>
				previewUrl ? [new URL(previewUrl).href] : [],
			),
		),
	);
	await page.route(
		(url) => previews.has(url.href),
		(route) => route.fulfill({ contentType: "audio/wav", body: wav }),
	);
}

test("switching playlists to English updates track labels and links but keeps the preview @playlist-detail", async ({
	page,
}) => {
	const lists = readPlaylists();
	const playable = lists
		.flatMap(({ slug, playlist }) =>
			playlist.tracks.map((track, index) => ({ slug, playlist, track, index })),
		)
		.filter(
			({ track }) =>
				track.url && track.previewUrl && (track.en?.title || track.en?.artist),
		);
	const sample =
		playable.find(({ track }) => track.en?.title && track.en.artist) ??
		playable[0];
	if (!sample?.track.url || !sample.track.previewUrl) {
		throw new Error("Expected a playable track with a translated label");
	}
	const { slug, playlist, track, index } = sample;
	const en = { ...track, ...track.en };
	const fields = "[data-am-title], [data-am-artist]";
	const english = [en.title, en.artist];
	expect(english).not.toEqual([track.title, track.artist]);
	const globalUrl = (original: string) => {
		const url = new URL(original);
		url.hostname = "geo.music.apple.com";
		return url.href;
	};

	await serveSilentPreview(page);
	await page.goto("/playlists/");
	const section = page.locator(`#${slug}`);
	const row = section.locator("li").nth(index);
	const link = row.locator("a");
	await expect(link).toHaveAttribute("href", sample.track.url);
	await expect(link.locator(fields)).toHaveText([track.title, track.artist]);
	await expect(
		section.getByRole("link", { name: "Apple Music で聴く" }),
	).toHaveAttribute("href", playlist.url);

	await page.locator('.language-switch a[hreflang="en"]').click();
	await expect(page).toHaveURL(/\/en\/playlists\/$/);
	await expect(
		section.getByRole("link", { name: "Listen on Apple Music" }),
	).toHaveAttribute("href", globalUrl(playlist.url));
	if (await row.isHidden()) await section.locator("summary").click();
	await expect(link).toHaveAttribute("href", globalUrl(sample.track.url));
	await expect(link.locator(fields)).toHaveText(english);
	if (en.album) await expect(link).toContainText(en.album);
	const preview = row.getByRole("button", {
		name: `Play a 30-second preview of ${en.title} by ${en.artist}`,
	});
	await expect(preview).toHaveAttribute(
		"data-am-preview-url",
		sample.track.previewUrl,
	);
	await preview.click();
	const player = page.getByRole("region", { name: "Preview player" });
	await expect(player.locator(fields)).toHaveText(english);

	const favorite = getThreeYearReplay(lists)?.tracks[0].track;
	if (favorite?.url) {
		const first = page
			.getByRole("region", {
				name: "Tracks that made my Replay three years in a row",
			})
			.getByRole("link")
			.first();
		await expect(first).toHaveAttribute("href", globalUrl(favorite.url));
		await expect(first.locator(fields)).toHaveText([
			favorite.en?.title ?? favorite.title,
			favorite.en?.artist ?? favorite.artist,
		]);
	}
});

test("playlist preview handles collapse, Escape and media pause @playlist-detail", async ({
	page,
}) => {
	await serveSilentPreview(page);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/playlists/", { waitUntil: "load" });
	const player = page.getByRole("region", { name: "試聴プレイヤー" });
	await expect(player).toBeHidden();
	const list = await firstTrackList(page);
	await list.locator("summary").click();
	const row = list.locator("li:has([data-am-preview-url])").first();
	const track = row.getByRole("button", { includeHidden: true });
	await track.click();
	await expect(track).toHaveAttribute("aria-pressed", "true");
	const title = await row.locator("[data-am-title]").textContent();
	if (!title) throw new Error("Missing track title");
	await expect(player.locator("[data-am-title]")).toHaveText(title);
	await expect(player).toBeInViewport({ ratio: 1 });
	const cardRadius = await page
		.locator("main header")
		.evaluate((card) => getComputedStyle(card).borderRadius);
	await expect(player).toHaveCSS("border-radius", cardRadius);
	await expect(player.locator(".am-glow")).toHaveCSS("animation-name", "none");
	await expect
		.poll(() =>
			player
				.getByRole("progressbar")
				.evaluate((bar: HTMLProgressElement) => bar.value),
		)
		.toBeGreaterThan(0);
	await expect(player).toContainText("/ 0:30");
	await list.getByRole("button", { name: "曲一覧を折りたたむ" }).click();
	await expect(track).toBeHidden();
	await expect(player).toBeInViewport({ ratio: 1 });
	await expect(list.locator("summary")).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(player).toBeHidden();
	await expect(list.locator("summary")).toBeFocused();
	await expect(track).toHaveAttribute("aria-pressed", "false");

	// Pausing the underlying media should also reset the controls.
	await page.locator("main [data-am-preview-url]:visible").first().click();
	await expect(player).toBeVisible();
	await page
		.locator("audio[data-am-preview-audio]")
		.evaluate((element: HTMLAudioElement) => element.pause());
	await expect(player).toBeHidden();
	await expect(page.locator("[data-am-playing]")).toHaveCount(0);
});

test("playlist preview starts, switches tracks and stops", async ({ page }) => {
	await serveSilentPreview(page);
	await page.goto("/playlists/");
	const buttons = page.locator("main [data-am-preview-url]:visible");
	const player = page.getByRole("region", { name: "試聴プレイヤー" });
	const audio = page.locator("audio[data-am-preview-audio]");

	const icon = () =>
		buttons.first().evaluate((el) => getComputedStyle(el, "::after").clipPath);
	await expect(buttons.first()).toHaveCSS("width", "40px");
	await expect(buttons.first()).toHaveCSS("height", "40px");
	await expect(page.locator("[data-am-preview-url] svg")).toHaveCount(0);
	expect(await icon()).toMatch(/^path\(/);
	await expect(player).toBeHidden();
	await buttons.first().click();
	await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
	expect(await icon()).toMatch(/^inset\(/);
	await expect(player).toBeVisible();
	await expect(audio).toHaveJSProperty("paused", false);
	const mute = player.getByRole("button", { name: "ミュート" });
	await mute.click();
	await expect(mute).toHaveAttribute("aria-pressed", "true");
	await expect(audio).toHaveJSProperty("muted", true);

	await buttons.nth(1).click();
	await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
	expect(await icon()).toMatch(/^path\(/);
	await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("[data-am-playing]")).toHaveCount(1);
	await expect(audio).toHaveJSProperty(
		"src",
		await buttons.nth(1).getAttribute("data-am-preview-url"),
	);
	await expect(mute).toHaveAttribute("aria-pressed", "true");
	await mute.click();
	await expect(audio).toHaveJSProperty("muted", false);
	await expect(audio).toHaveJSProperty("paused", false);

	await player.getByRole("button", { name: "試聴を停止" }).click();
	await expect(player).toBeHidden();
	await expect(audio).toHaveJSProperty("paused", true);
	await expect(page.locator("[data-am-playing]")).toHaveCount(0);
});

test("playlist preview keeps the volume, respects motion and fits small screens @playlist-detail", async ({
	page,
}) => {
	await serveSilentPreview(page);
	await page.goto("/en/playlists/");
	const buttons = page.locator("main [data-am-preview-url]:visible");
	const player = page.getByRole("region", { name: "Preview player" });
	const disc = player.locator(".am-disc img");
	const audio = page.locator("audio[data-am-preview-audio]");
	const mute = player.getByRole("button", { name: "Mute" });
	const volume = player.getByRole("slider", { name: "Preview volume" });
	// Use a local stand-in for one cover. Other artwork requests stay blocked.
	const cover =
		"data:image/svg+xml," +
		encodeURIComponent(
			'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><circle cx="48" cy="48" r="48"/></svg>',
		);
	await buttons.first().evaluate((button, src) => {
		const image = button.closest("li")?.querySelector("img");
		if (!image) throw new Error("Expected artwork");
		image.src = src;
	}, cover);
	await buttons.first().click();
	await expect(disc).toBeVisible();
	await expect(disc).toHaveAttribute("src", cover);
	await expect(disc).toHaveCSS("animation-name", "none");
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await expect(disc).not.toHaveCSS("animation-name", "none");
	await page.emulateMedia({ reducedMotion: "reduce" });
	await volume.fill("42");
	await expect(audio).toHaveJSProperty("volume", 0.42);
	await volume.press("ArrowRight");
	await expect(volume).toHaveAttribute("aria-valuetext", "43%");
	await volume.fill("0");
	await expect(mute).toHaveAttribute("aria-pressed", "true");
	await mute.click();
	await expect(volume).toHaveValue("43");
	await expect(audio).toHaveJSProperty("volume", 0.43);
	await buttons.nth(1).click();
	await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
	await expect(disc).toBeHidden();
	await expect(player.locator(".am-glow img")).toBeHidden();
	await expect(volume).toHaveValue("43");
	await volume.press("Escape");
	await expect(player).toBeHidden();
	await expect(buttons.nth(1)).toBeFocused();

	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await buttons.first().click();
	await expect(disc).toBeVisible();
	await expect(player).toBeInViewport({ ratio: 1 });
	await expect(volume).toBeHidden();
	await expect(mute).toBeInViewport({ ratio: 1 });
	await expect(
		player.getByRole("button", { name: "Stop preview" }),
	).toBeInViewport({ ratio: 1 });
	expect(
		await player
			.locator(".am-controls")
			.evaluate((el) => el.scrollWidth - el.clientWidth),
	).toBeLessThanOrEqual(0);
	await mute.press("Space");
	await expect(audio).toHaveJSProperty("muted", true);
	await expect(audio).toHaveJSProperty("paused", false);
});

test("playlist preview recovers from media errors and quick switches, then stops on the ended event @playlist-detail", async ({
	page,
}) => {
	await page.goto("/about/", { waitUntil: "load" });
	await waitForSwup(page);
	await page.locator('#navbar a[aria-label="Playlists"]').click();
	await expect(page.locator("html")).toHaveAttribute(
		"data-am-preview-ready",
		"",
	);
	const buttons = page.locator("main [data-am-preview-url]:visible");
	const player = page.locator("#am-player");

	// The default route blocks remote audio. A failed start must not leave a playing row.
	const previewUrl = await buttons.first().getAttribute("data-am-preview-url");
	const failed = page.waitForEvent(
		"requestfailed",
		(req) => req.url() === previewUrl,
	);
	await buttons.first().click();
	await failed;
	await expect(buttons.first()).not.toHaveAttribute("aria-busy");
	await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
	await expect(player).toBeHidden();

	await serveSilentPreview(page);
	await page.emulateMedia({ reducedMotion: "no-preference" });
	const audio = page.locator("audio[data-am-preview-audio]");

	// Both attempts on A use the same button. Rejection of the first play()
	// must leave the second attempt alone.
	await buttons.evaluateAll(([a, b]) => {
		if (!(a instanceof HTMLButtonElement && b instanceof HTMLButtonElement)) {
			throw new Error("Expected two preview buttons");
		}
		a.click();
		b.click();
		a.click();
	});
	await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("[data-am-playing]")).toHaveCount(1);
	await expect(page.locator("[data-am-preview-url][aria-busy]")).toHaveCount(0);
	await expect(player).toBeInViewport({ ratio: 1 });
	await expect(player.locator(".am-glow")).not.toHaveCSS(
		"animation-name",
		"none",
	);
	await expect(player).toContainText("/ 0:30");

	// Check the site's cleanup without racing a short sample or waiting 30 seconds.
	await expect(audio).toHaveJSProperty("paused", false);
	await audio.dispatchEvent("ended", { bubbles: false, cancelable: false });
	await expect(player).toBeHidden();
	await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
	await expect(audio).toHaveJSProperty("paused", true);

	await buttons.first().click();
	await player.getByRole("button", { name: "試聴を停止" }).click();
	await expect(player).toBeHidden();
	await expect(audio).toHaveJSProperty("paused", true);
});

test("playlist controls survive a Swup revisit @playlist-chromium", async ({
	page,
}) => {
	await serveSilentPreview(page);
	await page.goto("/playlists/", { waitUntil: "load" });
	await waitForSwup(page);
	await markDocument(page);

	const play = page.locator("main [data-am-preview-url]").first();
	const player = page.locator("#am-player");
	await play.click();
	await expect(player).toBeVisible();
	const aboutLink = page.locator('#navbar a[aria-label="About"]');
	await expect(aboutLink).toHaveCount(1);
	await Promise.all([page.waitForURL("**/about/"), aboutLink.click()]);
	await expect(
		page.getByRole("heading", { level: 1, name: "About" }),
	).toBeVisible();
	await expect(player).toHaveCount(0);
	await expect(page.locator("audio[data-am-preview-audio]")).toHaveJSProperty(
		"paused",
		true,
	);

	const playlistsLink = page.locator('#navbar a[aria-label="Playlists"]');
	await expect(playlistsLink).toHaveCount(1);
	await Promise.all([page.waitForURL("**/playlists/"), playlistsLink.click()]);

	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
	await verifyTrackListCollapse(page);
	await play.click();
	await expect(player).toBeVisible();
	await expect(page.locator("audio[data-am-preview-audio]")).toHaveCount(1);
	await play.click();
	await expect(player).toBeHidden();
});

test("the code copy button copies once per click after Swup revisits", async ({
	page,
}) => {
	// Start without Markdown. Swup must load the custom element on arrival
	// at About, without duplicating the copy handler on subsequent visits.
	type CopySmoke = Window & {
		__uiSmokeCopyCalls?: string[];
		__uiSmokePageLoads?: number;
	};
	await page.goto("/archive/", { waitUntil: "load" });
	await waitForSwup(page);
	await page.evaluate(() => {
		const smoke = window as CopySmoke;
		smoke.__uiSmokeCopyCalls = [];
		smoke.__uiSmokePageLoads = 0;
		Object.defineProperty(navigator.clipboard, "writeText", {
			configurable: true,
			value: (text: string) => {
				smoke.__uiSmokeCopyCalls?.push(text);
				return Promise.resolve();
			},
		});
		document.addEventListener("astro:page-load", () => {
			smoke.__uiSmokePageLoads = (smoke.__uiSmokePageLoads ?? 0) + 1;
		});
	});

	const archiveLink = page.locator('#navbar a[aria-label="Archive"]');
	const aboutLink = page.locator('#navbar a[aria-label="About"]');
	const visits = [
		{ link: aboutLink, url: "**/about/" },
		{ link: archiveLink, url: "**/archive/" },
		{ link: aboutLink, url: "**/about/" },
	];
	for (const [index, visit] of visits.entries()) {
		await Promise.all([page.waitForURL(visit.url), visit.link.click()]);
		// astro:page-load fires on Swup's page:view, after the scripts plugin
		// has re-inserted the page scripts on content:replace
		await expect
			.poll(() => page.evaluate(() => (window as CopySmoke).__uiSmokePageLoads))
			.toBe(index + 1);
	}
	await expect(
		page.getByRole("heading", { level: 1, name: "About" }),
	).toBeVisible();

	// No post has a code block yet, so add one in Expressive Code's shape
	await page.locator("main").evaluate((main) => {
		const pre = document.createElement("pre");
		pre.dataset.uiSmokeCopy = "";
		const code = document.createElement("code");
		const line = document.createElement("div");
		line.className = "code";
		line.textContent = "copy me";
		code.append(line);
		const button = document.createElement("button");
		button.className = "copy-btn";
		// The reset CSS leaves an empty button 0px wide, which cannot be clicked
		button.textContent = "Copy";
		const control = document.createElement("code-copy");
		const status = document.createElement("span");
		status.setAttribute("role", "status");
		control.append(button, status);
		pre.append(code, control);
		main.append(pre);
	});
	const copyButton = page
		.locator("pre[data-ui-smoke-copy]")
		.getByRole("button", { name: "コードをコピー" });
	await copyButton.click();
	await expect(copyButton).toHaveClass(/\bsuccess\b/);
	expect(
		await page.evaluate(() => (window as CopySmoke).__uiSmokeCopyCalls),
	).toEqual(["copy me"]);
});

test("Japanese About and the shared UI stay Japanese across Swup visits", async ({
	page,
}) => {
	await page.goto("/", { waitUntil: "load" });
	await waitForSwup(page);
	await markDocument(page);
	const html = page.locator("html");
	await expect(html).toHaveAttribute("lang", "ja");

	const aboutLink = page.locator('#navbar a[aria-label="About"]');
	await expect(aboutLink).toHaveCount(1);
	await Promise.all([page.waitForURL("**/about/"), aboutLink.click()]);
	await expect(
		page.getByRole("heading", { level: 1, name: /^About\s*#?$/ }),
	).toBeVisible();
	await expect(html).toHaveAttribute("lang", "ja");
	await expect(page.locator("main h2")).toHaveText([
		"職歴",
		"個人開発",
		"OSS 活動",
	]);
	await expect(page.locator("main")).toContainText(
		"ソフトウェアエンジニアの necofuryai（ねこふりゃい）です。",
	);
	await expect(page.locator("#experience-heading ~ ol > li")).toHaveCount(6);
	await expect(
		page.locator("#experience-heading ~ ol > li").first(),
	).toContainText("2026年〜現在");
	await expect(page.getByRole("region", { name: "個人開発" })).toContainText(
		"iOS 向けタスク管理アプリ",
	);
	const contributions = page.getByRole("region", { name: "OSS 活動" });
	await expect(contributions.locator("h3")).toHaveText(
		openSourceContributions.map((item) => item.title.ja),
	);
	await expect(contributions.locator("[data-status]").first()).toHaveText(
		"PR 作成済み",
	);
	await expectContributionLinks(contributions, "ja");
	const cloudflare = contributions.locator("ol > li").filter({
		hasText: "Cloudflare Skills",
	});
	await expect(cloudflare.locator("[data-status]")).toHaveText("リリース済み");
	await expect(
		page.locator('.language-switch:visible a[hreflang="en"]'),
	).toHaveAttribute("href", "/en/about/");
	await expect(page).toHaveTitle(
		"About necofuryai (ねこふりゃい) - necofuryai.dev",
	);
	const profiles = await page
		.locator('#sidebar a[rel~="me"]')
		.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
	expect(profiles).toContain("https://github.com/necofuryai");
	expect(await readJsonLd(page)).toMatchObject({
		"@type": "ProfilePage",
		mainEntity: { ...AUTHOR, sameAs: profiles },
	});
	// The page body inherits the language of the current site from <html>.
	expect(
		await page
			.locator("main h1")
			.evaluate((heading) => heading.closest("[lang]")?.tagName),
	).toBe("HTML");
	await expect(page.locator("#navbar")).toHaveAttribute("lang", "ja");
	await expect(page.locator("#sidebar")).toHaveAttribute("lang", "ja");
	await expect(page.locator("#banner-credit")).toHaveAttribute("lang", "ja");
	await expect(page.locator(".footer:visible > [lang]")).toHaveAttribute(
		"lang",
		"ja",
	);

	const homeLink = page.locator('#navbar a[aria-label="Home"]');
	await Promise.all([
		page.waitForURL((url) => url.pathname === "/"),
		homeLink.click(),
	]);
	await expect(html).toHaveAttribute("lang", "ja");
	// Swup updates the URL before the new page's head arrives.
	await expect
		.poll(() => readJsonLd(page))
		.toMatchObject({
			"@type": "WebSite",
			name: "necofuryai.dev",
			url: `${SITE_ORIGIN}/`,
		});
	await expect(page.locator("html")).toHaveAttribute(
		"data-test-swup",
		"active",
	);
});

test("search finds About and posts only in the current language", async ({
	page,
}) => {
	// Both translations have the same author names. Neither one should
	// cause a link to the other language in the Swup search panel.
	const searchInput = page.locator("#search-bar input");
	const searchPanel = page.locator("#search-panel");

	await page.goto("/", { waitUntil: "load" });
	for (const query of [
		"オブザーバビリティ",
		"depatrol",
		AUTHOR.name,
		AUTHOR.alternateName,
	]) {
		await searchInput.fill(query);
		await expect(searchPanel.locator('a[href="/about/"]')).toBeVisible();
		await expect(searchPanel.locator('a[href^="/en/"]')).toHaveCount(0);
		await searchInput.clear();
		await expect(searchPanel.locator('a[href="/about/"]')).toHaveCount(0);
	}

	if (hello) {
		await page.goto("/about/", { waitUntil: "load" });
		await searchInput.fill("開設");
		await expect(
			searchPanel.locator('a[href="/posts/hello-world/"]'),
		).toBeVisible();
	}

	await page.goto("/en/about/");
	await expect(searchInput).toHaveAttribute("placeholder", "Search");
	for (const query of ["observability", "depatrol", AUTHOR.name]) {
		await searchInput.fill(query);
		await expect(searchPanel.locator('a[href="/en/about/"]')).toBeVisible();
		await expect(searchPanel.locator('a[href="/about/"]')).toHaveCount(0);
		await searchInput.clear();
	}
	if (hello) {
		await searchInput.fill("Hello");
		await expect(
			searchPanel.locator('a[href="/en/posts/hello-world/"]'),
		).toBeVisible();
		await expect(
			searchPanel.locator('a[href="/posts/hello-world/"]'),
		).toHaveCount(0);
	}
});

test("the navbar follows the home breakpoint and stays reachable in landscape", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1024, height: 800 });
	await page.goto("/en/");
	await waitForSwup(page);
	// Supply scroll room even when the post list is empty.
	await page.locator("main").evaluate((el) => {
		el.style.minHeight = "200vh";
	});
	await page.evaluate(() => window.scrollTo({ top: 200, behavior: "instant" }));
	const navbar = page.locator("#navbar-wrapper");
	await page.setViewportSize({ width: 1023, height: 800 });
	await expect(navbar).toHaveClass(/navbar-hidden/);
	await page.setViewportSize({ width: 1024, height: 800 });
	await expect(navbar).not.toHaveClass(/navbar-hidden/);
	await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
	await page.setViewportSize({ width: 667, height: 320 });
	await expect(navbar).not.toHaveClass(/navbar-hidden/);
	await expect(page.locator("#nav-menu-switch")).toBeInViewport();
});

test.describe("static banner", () => {
	test.use({ javaScriptEnabled: false });

	test("the banner is visible at its normal scale without JavaScript", async ({
		page,
	}) => {
		for (const [path, width, height, square] of [
			["/", 1280, 800, false],
			["/en/about/", 375, 667, true],
		] as const) {
			await page.setViewportSize({ width, height });
			await page.goto(path);
			const banner = page.locator("#banner");
			// Playwright considers an element with opacity: 0 visible.
			await expect(banner).toHaveCSS("opacity", "1");
			await expect(banner).toHaveCSS("scale", "none");
			if (path === "/") {
				const box = await page.locator("#banner-wrapper").boundingBox();
				expect(box?.y).toBeCloseTo(0);
				expect(box?.height).toBeCloseTo(height * 0.65);
			}
			const image = banner.locator("img");
			await expect(image).toBeInViewport();
			await expect(image).toBeVisible();
			const [w, h] = await image.evaluate((img: HTMLImageElement) => [
				img.naturalWidth,
				img.naturalHeight,
			]);
			expect(w).toBeGreaterThan(0);
			expect(w === h).toBe(square);
		}
	});
});

test("desktop home banner rules shift the grid and keep the sidebar sticky offset", async ({
	page,
}) => {
	// Tailwind v4 では @layer 内のクラスに lg: バリアントが付かず、トップでも記事ページと
	// 同じ 35vh の帯になっていた。#sidebar-sticky のルールがユーティリティ top-4 に負けない
	// ことも確かめる。遷移アニメーション中の値を読まないよう transition は止める。
	const readBannerLayout = async () => {
		await page.addStyleTag({
			content: "*, *::before, *::after { transition: none !important; }",
		});
		await expect(page.locator("body")).toHaveClass(/\benable-banner\b/);
		return {
			extend: await page.evaluate(() =>
				Number.parseFloat(
					getComputedStyle(document.documentElement).getPropertyValue(
						"--banner-height-extend",
					),
				),
			),
			gridTranslate: await page
				.locator("#main-grid")
				.evaluate((el) => getComputedStyle(el).translate),
			sidebarTop: await page
				.locator("#sidebar-sticky")
				.evaluate((el) => getComputedStyle(el).top),
		};
	};

	// 30vh is 243.3px here. The rounded offset must also reach the grid.
	await page.setViewportSize({ width: 1280, height: 811 });
	await page.goto("/", { waitUntil: "load" });
	const home = await readBannerLayout();
	expect(home.extend).toBe(240);
	expect(home.gridTranslate).toBe(`0px ${home.extend}px`);
	expect(home.sidebarTop).toBe(`${16 - home.extend}px`);

	await page.goto("/archive/", { waitUntil: "load" });
	const archive = await readBannerLayout();
	expect(archive.gridTranslate).toBe("none");
	expect(archive.sidebarTop).toBe("16px");
});

// こでびる様の X のプロフィール。バナーのピル、フッター、プロフィール欄が指す
const CREDIT_HREF = "https://x.com/kodebiru2";

test("banner and avatar use the prepared AVIF images and credit the artist", async ({
	page,
}) => {
	// CI は SITE_ASSETS_SOURCE=placeholder で同じ寸法の仮の画像を使う。原画が無くても
	// srcset の幅と URL、クレジットのリンクは本番と同じになる。
	await page.goto("/", { waitUntil: "load" });

	const banner = page.locator("#banner img");
	await expect(banner).toHaveCount(1);
	await expect(banner).toHaveAttribute("fetchpriority", "high");
	await expect(banner).toHaveAttribute(
		"src",
		/^\/_astro\/witch-banner\.[\w-]+\.avif$/,
	);
	await expect(banner).toHaveAttribute("width", "3840");
	const candidates = ((await banner.getAttribute("srcset")) ?? "")
		.split(",")
		.map((candidate) => candidate.trim().split(/\s+/));
	expect(candidates.map(([, width]) => width)).toEqual([
		"1366w",
		"1920w",
		"2560w",
		"2880w",
		"3200w",
		"3840w",
	]);
	for (const [candidateUrl] of candidates) {
		expect(candidateUrl).toMatch(/^\/_astro\/witch-banner\.[\w-]+\.avif$/);
	}
	await expect
		.poll(() =>
			banner.evaluate((img: HTMLImageElement) =>
				img.complete ? img.naturalWidth : 0,
			),
		)
		.toBeGreaterThan(0);

	const credit = page.locator("#banner-credit");
	await expect(credit).toHaveAttribute("href", CREDIT_HREF);
	await expect(credit).toContainText("Illustration: こでびる");

	// フッターは名前だけをリンクにし、"Illustration:" はリンクの外に置く
	const footerCredit = page
		.locator(`.footer a[href="${CREDIT_HREF}"]`)
		.filter({ visible: true });
	await expect(footerCredit).toHaveText("こでびる");
	await expect(footerCredit).toHaveAttribute("rel", "noopener");
	await expect(page.locator(".footer").filter({ visible: true })).toContainText(
		"Illustration: こでびる",
	);

	// プロフィール欄の紹介文の下にも、名前だけをリンクにして載せる
	const profileCredit = page.locator(`#sidebar a[href="${CREDIT_HREF}"]`);
	await expect(profileCredit).toHaveText("こでびる");
	await expect(profileCredit).toHaveAttribute("target", "_blank");
	await expect(profileCredit).toHaveAttribute("rel", "noopener");
	await expect(profileCredit.locator("..")).toContainText(
		"icon & header: こでびる 様",
	);
	await expect(page.locator('a[href*="coconala.com"]')).toHaveCount(0);

	const avatar = page.locator('#sidebar a[href="/about/"] img');
	await expect(avatar).toHaveAttribute("alt", "");
	await expect(avatar).toHaveAttribute(
		"src",
		/^\/_astro\/witch-avatar\.[\w-]+\.avif$/,
	);
	await expect(avatar).toHaveAttribute("width", "1024");
	await expect(avatar).toHaveAttribute("height", "1024");
	await expect(avatar).toHaveAttribute("loading", "lazy");
});

test.describe("responsive banner", () => {
	test.use({ deviceScaleFactor: 3 });

	for (const [width, height, square] of [
		[390, 844, true],
		[375, 667, true],
		[390, 600, true],
		[391, 600, false],
		[768, 1280, false],
		[667, 375, false],
		[1280, 720, false],
	] as const) {
		test(`requests only the ${square ? "square" : "wide"} banner at ${width}x${height}`, async ({
			page,
		}) => {
			const requests: string[] = [];
			page.on("request", (request) => {
				if (request.url().includes("/_astro/witch-banner."))
					requests.push(request.url());
			});
			await page.setViewportSize({ width, height });
			await page.goto("/");
			const banner = page.locator("#banner picture img");
			await expect(banner).toHaveCSS("object-fit", "cover");
			await expect(banner).toHaveCSS("object-position", "50% 50%");
			const current = await banner.evaluate(async (img: HTMLImageElement) => {
				await img.decode();
				return {
					src: img.currentSrc,
					square: img.naturalWidth === img.naturalHeight,
					width: img.clientWidth,
					height: img.clientHeight,
				};
			});
			expect(current.square).toBe(square);
			expect(current.width).toBe(width);
			expect(current.height).toBe(Math.round(height * 0.65));
			const source = square ? page.locator("#banner picture source") : banner;
			const candidates = ((await source.getAttribute("srcset")) ?? "")
				.split(",")
				.map((item) => item.trim().split(/\s+/));
			const chosen = candidates.find(
				([src]) => new URL(src, page.url()).href === current.src,
			);
			expect(chosen).toBeDefined();
			if (width === 390 && height === 844) expect(chosen?.[1]).toBe("1680w");
			expect(requests).toEqual([current.src]);
		});
	}

	test("switches crops on rotation and keeps the banner across Swup visits", async ({
		page,
	}) => {
		await page.emulateMedia({ colorScheme: "dark" });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/en/");
		await waitForSwup(page);
		const image = page.locator("#banner img");
		const selected = () =>
			image.evaluate((img: HTMLImageElement) => img.currentSrc);
		const portrait = await selected();
		await followSwupLink(
			page.locator('main .content-tabs a[href="/en/bits/"]'),
		);
		await expect(page).toHaveURL("/en/bits/");
		expect(await selected()).toBe(portrait);
		await page.setViewportSize({ width: 844, height: 390 });
		await expect.poll(selected).not.toBe(portrait);
		await image.evaluate((img: HTMLImageElement) => img.decode());
		expect(
			await image.evaluate(
				(img: HTMLImageElement) => img.naturalWidth > img.naturalHeight,
			),
		).toBe(true);
		await page.setViewportSize({ width: 390, height: 844 });
		await expect.poll(selected).toBe(portrait);
	});
});

test.describe("responsive profile avatar", () => {
	test.use({ deviceScaleFactor: 2 });

	for (const [viewport, size] of [
		[390, 168],
		[768, 192],
		[1280, 256],
	]) {
		test(`loads just the 2x avatar at ${viewport}px`, async ({ page }) => {
			const requests: string[] = [];
			page.on("request", (request) => {
				if (request.url().includes("/_astro/witch-avatar."))
					requests.push(request.url());
			});
			await page.setViewportSize({ width: viewport, height: 844 });
			await page.goto("/");
			const avatar = page.locator('#sidebar a[href="/about/"] img');
			await avatar.scrollIntoViewIfNeeded();
			const { currentSrc, srcset, width, height } = await avatar.evaluate(
				async (img: HTMLImageElement) => {
					await img.decode();
					return {
						currentSrc: img.currentSrc,
						srcset: img.srcset,
						width: img.clientWidth,
						height: img.clientHeight,
					};
				},
			);
			expect([width, height]).toEqual([size, size]);
			const candidates = srcset
				.split(",")
				.map((item) => item.trim().split(/\s+/));
			const chosen = candidates.find(
				([url]) => new URL(url, page.url()).href === currentSrc,
			);
			expect(chosen?.[1]).toBe(`${size * 2}w`);
			expect(requests).toEqual([currentSrc]);
		});
	}
});

test("non-post pages share the prepared 1200x630 JPEG as the default social image", async ({
	page,
	request,
}) => {
	// CI は仮の画像から切り抜く。URL、寸法の宣言、配信の形式は本番と同じになる
	const expected = "https://necofuryai.dev/og/witch-banner.jpg";
	for (const path of ["/", "/en/"]) {
		await page.goto(path, { waitUntil: "load" });
		const meta = (selector: string) => page.locator(`head ${selector}`);
		await expect(meta('meta[property="og:image"]')).toHaveAttribute(
			"content",
			expected,
		);
		await expect(meta('meta[name="twitter:image"]')).toHaveAttribute(
			"content",
			expected,
		);
		await expect(meta('meta[property="og:image:type"]')).toHaveAttribute(
			"content",
			"image/jpeg",
		);
		await expect(meta('meta[property="og:image:width"]')).toHaveAttribute(
			"content",
			"1200",
		);
		await expect(meta('meta[property="og:image:height"]')).toHaveAttribute(
			"content",
			"630",
		);
		await expect(meta('meta[property="og:image:alt"]')).toHaveAttribute(
			"content",
			/こでびる/,
		);
		await expect(meta('meta[name="twitter:image:alt"]')).toHaveAttribute(
			"content",
			/こでびる/,
		);
	}
	// request は page.route を通らないので、外部への中断の対象にならない
	const response = await request.get(new URL(expected).pathname, {
		maxRedirects: 0,
	});
	expect(response.status()).toBe(200);
	expect(response.headers()["content-type"]).toMatch(/^image\/jpeg\b/);
	expect([...(await response.body()).subarray(0, 3)]).toEqual([
		0xff, 0xd8, 0xff,
	]);
});

test("pages link the favicons resized from the avatar", async ({
	page,
	request,
}) => {
	// CI は仮の画像から縮小する。パス、寸法の宣言、配信の形式は本番と同じになる
	const expected = [32, 128, 180, 192].map((size) => ({
		href: `/favicon/witch-avatar-${size}.png`,
		sizes: `${size}x${size}`,
		media: null,
	}));
	for (const path of ["/", markdownPath]) {
		await page.goto(path, { waitUntil: "load" });
		const icons = await page
			.locator('head link[rel="icon"]')
			.evaluateAll((links) =>
				links.map((link) => ({
					href: link.getAttribute("href"),
					sizes: link.getAttribute("sizes"),
					media: link.getAttribute("media"),
				})),
			);
		expect(icons).toEqual(expected);
	}

	// request は page.route を通らないので、外部への中断の対象にならない
	for (const { href, sizes } of expected) {
		const response = await request.get(href);
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toMatch(/^image\/png\b/);
		// PNG の署名と、IHDR に書かれた幅と高さ (ビッグエンディアン)
		const body = await response.body();
		expect([...body.subarray(0, 8)]).toEqual([
			0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		]);
		expect(`${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`).toBe(sizes);
	}
	// テンプレートの favicon はもう配信しない
	const template = await request.get("/favicon/favicon-light-32.png");
	expect(template.status()).toBe(404);
});

// 依頼時のガイドの顔の枠 (3840x2160 の原画での座標)。原画は使わず、同じ寸法の仮の
// 画像の描画位置から写像する
const GUIDE = {
	width: 3840,
	height: 2160,
	face: { left: 1100, right: 2740, top: 940, bottom: 1260 },
} as const;

async function measureBanner(page: Page) {
	return page.evaluate(async ({ width, height, face }) => {
		// Layout updates --banner-height-extend on resize. Read the stars and
		// the guide in the same frame after that handler has run.
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => resolve()),
		);
		// バナーの transition とクレジットの onload-animation が終わってから測る
		await Promise.all(
			["banner-wrapper", "main-grid"].flatMap((id) =>
				(document.getElementById(id)?.getAnimations({ subtree: true }) ?? [])
					.filter(
						(animation) =>
							animation.effect?.getComputedTiming().endTime !==
							Number.POSITIVE_INFINITY,
					)
					.map((animation) => animation.finished.catch(() => undefined)),
			),
		);
		const rect = (selector: string) => {
			const element = document.querySelector(selector);
			if (!element) throw new Error(`${selector} not found`);
			return element.getBoundingClientRect();
		};
		const img = rect("#banner img");
		const [px, py] = getComputedStyle(
			document.querySelector("#banner img") as Element,
		)
			.objectPosition.split(" ")
			.map((value) => Number.parseFloat(value) / 100);
		const scale = Math.max(img.width / width, img.height / height);
		const ox = img.left + (img.width - width * scale) * px;
		const oy = img.top + (img.height - height * scale) * py;
		const bounds = (selector: string) => {
			const { left, right, top, bottom } = rect(selector);
			return { left, right, top, bottom };
		};
		const credit = bounds("#banner-credit");
		const hit = document.elementFromPoint(
			(credit.left + credit.right) / 2,
			(credit.top + credit.bottom) / 2,
		);
		return {
			credit,
			points: Array.from(
				document.querySelectorAll("#banner-stars span"),
				(star) => {
					const { left, right, top, bottom } = star.getBoundingClientRect();
					return {
						left,
						right,
						top,
						bottom,
						animation: getComputedStyle(star).animationName,
					};
				},
			).filter((star) => star.right > star.left),
			banner: bounds("#banner-wrapper"),
			navbar: bounds("#navbar-wrapper"),
			grid: bounds("#main-grid"),
			face: {
				left: ox + face.left * scale,
				top: oy + face.top * scale,
				right: ox + face.right * scale,
				bottom: oy + face.bottom * scale,
			},
			textWidth: rect("#banner-credit > div").width,
			creditOnTop: Boolean(hit?.closest("#banner-credit")),
		};
	}, GUIDE);
}

test("banner stars span the visible illustration and clear the face, credit and navigation", async ({
	page,
}) => {
	for (const path of ["/", markdownPath]) {
		await page.goto(path);
		const stars = page.locator("#banner-stars");
		await expect(stars).toHaveAttribute("aria-hidden", "true");
		await expect(stars).toHaveCSS("pointer-events", "none");
		// Reduced motion leaves each star at its full size with no animation.
		for (const [width, height] of [
			[1920, 1080],
			[1280, 720],
			[1024, 596],
			[768, 1024],
			[390, 844],
			[375, 667],
			[320, 596],
		]) {
			await page.setViewportSize({ width, height });
			const { face, credit, navbar, grid, banner, points } =
				await measureBanner(page);
			const screen = `${width}x${height} ${path}`;
			expect(points.length, screen).toBeGreaterThan(1);
			// Require both the upper and lower portions, even when portrait
			// cropping leaves little room on either side of the face.
			const sky = points.filter(
				(star) => star.top >= navbar.bottom && star.bottom <= grid.top,
			);
			const band = (grid.top - navbar.bottom) / 4;
			expect(
				sky.some((star) => star.top < navbar.bottom + band),
				screen,
			).toBe(true);
			expect(
				sky.some((star) => star.bottom > grid.top - band),
				screen,
			).toBe(true);
			expect(
				sky.some((star) => star.left < width / 4),
				screen,
			).toBe(true);
			expect(
				sky.some((star) => star.right > width * 0.75),
				screen,
			).toBe(true);
			if (width === 1920) {
				expect(points.some((star) => star.bottom < navbar.bottom)).toBe(true);
				expect(points.some((star) => star.top > grid.top)).toBe(true);
			}
			for (const star of points) {
				const label = `${screen} ${JSON.stringify(star)}`;
				expect(star.animation, label).toBe("none");
				expect(star.top, label).toBeGreaterThanOrEqual(0);
				expect(star.bottom, label).toBeLessThanOrEqual(banner.bottom);
				expect(star.left, label).toBeGreaterThanOrEqual(banner.left);
				expect(star.right, label).toBeLessThanOrEqual(banner.right);
				for (const box of [face, credit, navbar, grid]) {
					expect(
						star.left >= box.right ||
							star.right <= box.left ||
							star.top >= box.bottom ||
							star.bottom <= box.top,
						label,
					).toBe(true);
				}
			}
		}
		await page.setViewportSize({ width: 667, height: 375 });
		await expect(stars).toBeHidden();
	}
});

test("banner stars respect reduced motion and the reader's preference across visits", async ({
	page,
}) => {
	await page.goto("/");
	await waitForSwup(page);
	const stars = page.locator("#banner-stars");
	const point = stars.locator("span:visible").first();
	await expect(point).toHaveCSS("animation-name", "none");
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await expect(point).not.toHaveCSS("animation-name", "none");
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expect(point).toHaveCSS("animation-name", "none");
	await page.locator("#display-settings-switch").click();
	const toggle = page.getByRole("checkbox", { name: "バナーに星を表示" });
	await toggle.uncheck();
	await expect(stars).toBeHidden();
	await page.locator('#navbar a[aria-label="About"]').click();
	await expect(page).toHaveURL("/about/");
	await expect(stars).toHaveCount(1);
	await expect(stars).toBeHidden();
	await page.goto("/en/");
	await expect(stars).toBeHidden();
	await page.getByRole("button", { name: "Display Settings" }).click();
	await page
		.getByRole("checkbox", { name: "Show stars on the banner" })
		.check();
	await expect(stars).toBeVisible();
	await reloadInDarkMode(page);
	await expect(point).toBeVisible();
});

// 背の低いスマホでは、顔の枠が画面の幅をほぼ横切るので、クレジットは枠の下の帯
// (枠の下端からカードの上端まで) に収める。390x750 と 375x627 は、実機の Safari の
// vh (ツールバーを除いた高さ) に近い値
for (const [width, height] of [
	[375, 667],
	[360, 780],
	[390, 750],
	[375, 627],
] as const) {
	for (const path of ["/", markdownPath]) {
		test(`banner credit clears the guide face box at ${width}x${height} ${path}`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height });
			await page.goto(path, { waitUntil: "load" });
			const credit = page.locator("#banner-credit");
			await expect(credit).toBeVisible();
			await expect(page.locator("#banner")).not.toHaveClass(/scale-105/);
			const m = await measureBanner(page);
			const clear =
				m.credit.top >= m.face.bottom + 2 ||
				m.credit.bottom <= m.face.top - 2 ||
				m.credit.left >= m.face.right + 2 ||
				m.credit.right <= m.face.left - 2;
			expect(
				clear,
				`credit ${JSON.stringify(m.credit)} vs face ${JSON.stringify(m.face)}`,
			).toBe(true);
			// バナーの見える帯に収まり、ほかの要素に覆われない
			expect(m.credit.top).toBeGreaterThanOrEqual(m.navbar.bottom);
			expect(m.credit.bottom).toBeLessThanOrEqual(m.grid.top);
			expect(m.creditOnTop).toBe(true);
			expect(m.textWidth).toBeGreaterThan(60);
			await expect(credit).toHaveAccessibleName(/Illustration: こでびる/);
		});
	}
}

test("banner credit hides where it would reach the face or the band cannot hold it, and the footer and profile still credit the artist", async ({
	page,
}) => {
	// 375x553 と 390x580 は顔の枠に 2px 以内まで近づく高さ。844x390 と 667x375 は
	// ナビバーとカードの間に収まらない横向きの画面
	for (const [width, height] of [
		[375, 553],
		[390, 580],
		[844, 390],
		[667, 375],
	] as const) {
		await page.setViewportSize({ width, height });
		await page.goto(markdownPath, { waitUntil: "load" });
		await expect(page.locator("#banner-credit")).toBeHidden();
		await expect(
			page
				.locator(`.footer a[href="${CREDIT_HREF}"]`)
				.filter({ visible: true }),
		).toHaveText("こでびる");
		await expect(
			page.locator(".footer").filter({ visible: true }),
		).toContainText("Illustration: こでびる");
		await expect(
			page
				.locator(`#sidebar a[href="${CREDIT_HREF}"]`)
				.filter({ visible: true }),
		).toHaveText("こでびる");
	}
});

test("desktop keeps the banner credit pill above the cards", async ({
	page,
}) => {
	for (const path of ["/", markdownPath]) {
		await page.goto(path, { waitUntil: "load" });
		await expect(page.locator("#banner-credit")).toBeVisible();
		const m = await measureBanner(page);
		const gridRight = await page
			.locator("#main-grid")
			.evaluate((element) => element.getBoundingClientRect().right);
		expect(m.credit.bottom - m.credit.top).toBeCloseTo(36, 0);
		expect(m.credit.top).toBeCloseTo(m.grid.top - 52, 0);
		expect(m.credit.right).toBeCloseTo(gridRight - 16, 0);
		expect(m.creditOnTop).toBe(true);
	}
});

test("dark mode fades the banner's bottom edge inside the card overlap", async ({
	page,
}) => {
	// project は colorScheme: "light" 固定なので、テーマは localStorage とボタンで選ぶ
	await page.addInitScript(() => {
		if (localStorage.getItem("theme") === null) {
			localStorage.setItem("theme", "light");
		}
	});
	const html = page.locator("html");
	const wrapper = page.locator("#banner-wrapper");
	const maskImage = () =>
		wrapper.evaluate((element) =>
			getComputedStyle(element).getPropertyValue("mask-image"),
		);

	await page.goto("/", { waitUntil: "load" });
	await expect(html).not.toHaveClass(/\bdark\b/);
	expect(await maskImage()).toBe("none");

	await page.getByRole("button", { name: "表示テーマ" }).click();
	await expect(html).toHaveClass(/\bdark\b/);
	await expect.poll(maskImage).toContain("linear-gradient");

	// フェードの長さは、カードの上端からバナーの下端までの重なりと同じ。トップ (wrapper
	// ごと translate する) と記事 (#banner だけがずれる) の両方で確かめる
	for (const path of ["/", markdownPath]) {
		await page.goto(path, { waitUntil: "load" });
		await page.addStyleTag({
			content: "*, *::before, *::after { transition: none !important; }",
		});
		await expect(html).toHaveClass(/\bdark\b/);
		expect(await maskImage()).toContain("linear-gradient");
		const { fade, overlap } = await wrapper.evaluate((element) => {
			const rootFontSize = Number.parseFloat(
				getComputedStyle(document.documentElement).fontSize,
			);
			const grid = document.getElementById("main-grid");
			return {
				fade:
					Number.parseFloat(
						getComputedStyle(element).getPropertyValue("--banner-fade-length"),
					) * rootFontSize,
				overlap: grid
					? element.getBoundingClientRect().bottom -
						grid.getBoundingClientRect().top
					: Number.NaN,
			};
		});
		expect(fade).toBe(56);
		expect(overlap).toBeCloseTo(fade, 0);
	}

	// md 未満はカードが全幅でバナーの下端を覆うので、ダークでも掛けない
	await page.setViewportSize({ width: 375, height: 667 });
	expect(await maskImage()).toBe("none");
});
