import { expect, type Page } from "@playwright/test";
import type { ReactionItem } from "../../src/utils/reactions/client";
import { bitId, reactionItem, sampleList, test } from "./bit-fixture";
import { articlePath } from "./routes";

test.beforeEach(async ({ page }) => {
	await sampleList(page, { reactions: true });
});

async function counts(page: Page, first: () => ReactionItem) {
	await page.route("**/api/bits/reactions?*", (route) => {
		const ids = new URL(route.request().url()).searchParams
			.get("ids")
			?.split(",");
		return route.fulfill({
			json: {
				items: ids?.map((id) =>
					id === bitId(0) ? first() : reactionItem(Number(id.slice(-12))),
				),
			},
		});
	});
}

const card = 'article[data-bit="b0"]';
const trigger = "「Bit 0」にリアクションを追加";

test("a reaction picker can reopen before its previous close event arrives", async ({
	page,
}) => {
	await counts(page, () => reactionItem(0));
	await page.goto("/bits/");
	const add = page.locator(card).getByRole("button", { name: trigger });
	await add.press("Enter");
	const dialog = page.getByRole("dialog", { name: "リアクションを追加" });
	const first = dialog.getByRole("button", { name: "いいね", exact: true });
	await expect(first).toBeFocused();
	// Focus returns immediately, but the browser queues the close event.
	// Reactivate the trigger in the same task to exercise that interval.
	await dialog.evaluate(async (picker: HTMLDialogElement) => {
		const closed = new Promise<void>((resolve) =>
			picker.addEventListener("close", () => resolve(), { once: true }),
		);
		picker.close();
		(document.activeElement as HTMLButtonElement).click();
		await closed;
	});
	await expect(first).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(add).toBeFocused();
});

test("a Bit supports multiple stamps, keyboard toggling and one first-cookie retry", async ({
	page,
}) => {
	let item = reactionItem(0, { thumbs_up: 2 });
	await counts(page, () => item);
	const writes: string[] = [];
	await page.route("**/api/bits/*/reactions/*", async (route) => {
		const request = route.request();
		expect(request.postData()).toBeNull();
		writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
		if (writes.length === 1)
			return route.fulfill({ status: 428, json: { error: "cookie_required" } });
		if (writes.length === 2)
			item = reactionItem(0, { thumbs_up: 2, thumbs_down: 1 }, ["thumbs_down"]);
		if (writes.length === 3)
			item = reactionItem(0, { thumbs_up: 3, thumbs_down: 1 }, [
				"thumbs_up",
				"thumbs_down",
			]);
		if (writes.length === 4)
			item = reactionItem(0, { thumbs_up: 3 }, ["thumbs_up"]);
		return route.fulfill({ json: item });
	});
	await page.goto("/bits/");
	const thread = page.locator(card);
	const add = thread.getByRole("button", { name: trigger });
	const bar = thread.getByRole("group", { name: "リアクション" });
	await expect(bar.getByRole("button")).toHaveCount(2);
	const up = bar.getByRole("button", { name: /^いいね、/ });
	await expect(up).toHaveAttribute("aria-pressed", "false");
	await add.press("Enter");
	const dialog = page.getByRole("dialog", { name: "リアクションを追加" });
	const choices = dialog.locator("button[aria-pressed]");
	await expect(choices).toHaveCount(7);
	const labels = [
		"いいね",
		"よくないね",
		"好き",
		"おめでとう",
		"気になる",
		"なるほど",
		"すごい",
	];
	for (const [i, name] of labels.entries()) {
		await expect(choices.nth(i)).toHaveAccessibleName(name);
	}
	await expect(choices.first()).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(add).toBeFocused();
	expect(writes).toHaveLength(0);
	await add.press("Space");
	await expect(choices.first()).toBeFocused();
	await page.keyboard.press("ArrowLeft");
	await expect(choices.last()).toBeFocused();
	await page.keyboard.press("Home");
	await page.keyboard.press("ArrowRight");
	await expect(
		dialog.getByRole("button", { name: "よくないね" }),
	).toBeFocused();
	await page.keyboard.press("Enter");
	const down = bar.getByRole("button", { name: "よくないね、1件" });
	await expect(down).toHaveAttribute("aria-pressed", "true");
	await expect(down.locator("svg")).toHaveCount(1);
	await expect(add).toBeFocused();
	await up.click();
	await expect(up).toHaveAccessibleName("いいね、3件");
	await expect(up).toHaveAttribute("aria-pressed", "true");
	await add.click();
	await expect(dialog.locator('button[aria-pressed="true"]')).toHaveCount(2);
	await dialog.getByRole("button", { name: "閉じる" }).click();
	await down.press("Enter");
	await expect(down).toHaveCount(0);
	await expect(add).toBeFocused();
	await expect(thread.getByRole("status")).toContainText("取り消しました");
	const path = `/api/bits/${bitId(0)}/reactions`;
	expect(writes).toEqual([
		`PUT ${path}/thumbs_down`,
		`PUT ${path}/thumbs_down`,
		`PUT ${path}/thumbs_up`,
		`DELETE ${path}/thumbs_down`,
	]);
});

test("removing the last reaction keeps focus where the reader moved it", async ({
	page,
}) => {
	await counts(page, () => reactionItem(0, { heart: 1 }, ["heart"]));
	const release = Promise.withResolvers<void>();
	await page.route("**/api/bits/*/reactions/heart", async (route) => {
		await release.promise;
		await route.fulfill({ json: reactionItem(0) });
	});
	await page.goto("/bits/");
	const thread = page.locator(card);
	const heart = thread.getByRole("button", { name: "好き、1件" });
	const sort = page.getByLabel("投稿の並び順");
	try {
		await heart.press("Enter");
		await expect(heart).toBeDisabled();
		await sort.focus();
	} finally {
		release.resolve();
	}
	await expect(heart).toHaveCount(0);
	await expect(thread.getByRole("button", { name: trigger })).toBeEnabled();
	await expect(sort).toBeFocused();
});

test("the English picker and seven counts fit on a narrow dark screen", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.emulateMedia({ colorScheme: "dark" });
	await counts(page, () =>
		reactionItem(
			0,
			{
				thumbs_up: 12345,
				thumbs_down: 7,
				heart: 21,
				tada: 1,
				eyes: 1,
				bulb: 3,
				rocket: 1,
			},
			["thumbs_up"],
		),
	);
	await page.goto("/en/bits/");
	const thread = page.locator(card);
	const buttons = thread
		.getByRole("group", { name: "Reactions" })
		.getByRole("button");
	await expect(buttons).toHaveCount(8);
	await expect(buttons.first()).toHaveAccessibleName("Like, 12345 reactions");
	await expect(buttons.nth(6)).toHaveAccessibleName("Awesome, 1 reaction");
	await expect(page.locator("html")).toHaveClass(/\bdark\b/);
	expect(
		await buttons.evaluateAll((elements) =>
			elements.every((el) => {
				const box = el.getBoundingClientRect();
				return (
					box.width >= 44 &&
					box.height >= 44 &&
					box.left >= 0 &&
					box.right <= innerWidth
				);
			}),
		),
	).toBe(true);
	await thread
		.getByRole("button", { name: "Add a reaction to “Bit 0”" })
		.click();
	const dialog = page.getByRole("dialog", { name: "Add a reaction" });
	await expect(
		dialog.getByRole("button", { name: "Like", pressed: true }),
	).toBeVisible();
	await expect(
		dialog.getByRole("button", { name: "Dislike", pressed: false }),
	).toBeVisible();
	for (const label of [
		"Love",
		"Celebrate",
		"Interested",
		"Insightful",
		"Awesome",
	]) {
		await expect(dialog.getByRole("button", { name: label })).toBeInViewport();
	}
	expect(
		await dialog.evaluate(
			(el) =>
				el.scrollWidth <= el.clientWidth &&
				el.getBoundingClientRect().right <= innerWidth,
		),
	).toBe(true);
	await page.keyboard.press("Escape");
	await expect(thread.locator("button[data-share-url]")).toBeVisible();
});

test("blocked cookies and throttling leave the last confirmed counts intact", async ({
	page,
}) => {
	await counts(page, () => reactionItem(0, { heart: 2 }));
	let attempts = 0;
	await page.route("**/api/bits/*/reactions/heart", async (route) => {
		attempts++;
		if (attempts <= 2)
			return route.fulfill({ status: 428, json: { error: "cookie_required" } });
		return route.fulfill({
			status: 429,
			headers: { "Retry-After": "60" },
			json: { error: "rate_limited" },
		});
	});
	await page.goto("/bits/");
	const thread = page.locator(card);
	const love = thread.getByRole("button", { name: "好き、2件" });
	await love.click();
	await expect(thread.getByRole("status")).toContainText("Cookie");
	await expect(love).toHaveAttribute("aria-pressed", "false");
	expect(attempts).toBe(2);
	await love.click();
	await expect(thread.getByRole("status")).toContainText("1分");
	await expect(love).toHaveAttribute("aria-pressed", "false");
	expect(attempts).toBe(3);
});

test("a lost write response triggers a read, never a duplicate or optimistic vote", async ({
	page,
}) => {
	let item = reactionItem(0, { eyes: 1 });
	await counts(page, () => item);
	const pending = Promise.withResolvers<void>();
	let attempts = 0;
	await page.route("**/api/bits/*/reactions/eyes", async (route) => {
		attempts++;
		await pending.promise;
		item = reactionItem(0, { eyes: 2 }, ["eyes"]);
		await route.abort("failed");
	});
	await page.goto("/bits/");
	const thread = page.locator(card);
	const eyes = thread.getByRole("button", { name: "気になる、1件" });
	try {
		await eyes.click();
		await expect(eyes).toBeDisabled();
		await eyes.press("Space");
		await expect(eyes).toHaveAttribute("aria-pressed", "false");
	} finally {
		pending.resolve();
	}
	await expect(
		thread.getByRole("button", { name: "気になる、2件", pressed: true }),
	).toBeVisible();
	await expect(thread.getByRole("status")).toContainText("最新");
	expect(attempts).toBe(1);
});

test("only Bits call the Bits API and Swup restores one working bar per card", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	const calls: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("/api/bits/")) calls.push(request.method());
	});
	await counts(page, () => reactionItem(0));
	await page.goto(articlePath);
	await expect(page.locator("html")).toHaveClass(/\bswup-enabled\b/);
	await page.locator('#navbar a[href="/"]').first().click();
	await expect(page).toHaveURL("/");
	await expect(page.locator("main .content-tabs")).toBeVisible();
	expect(calls).toEqual([]);
	const tabs = page.locator("main .content-tabs");
	await tabs.getByRole("link", { name: "Bits" }).click();
	const add = page.getByRole("button", { name: trigger });
	await expect(add).toBeVisible();
	await tabs.getByRole("link", { name: "記事" }).click();
	await expect(page).toHaveURL("/");
	await page.goBack();
	await expect(add).toBeVisible();
	await add.click();
	await expect(page.getByRole("dialog")).toHaveCount(1);
	expect(calls).toEqual(["GET", "GET"]);
	expect(errors).toEqual([]);
});
