import { expect, type Locator, type Page } from "@playwright/test";
import { reactionItem, test } from "./bit-fixture";
import { posts, postUrl } from "./routes";

// Local previews may have been built with the switch set only at build time.
// When CI supplies it to both steps, missing markup must fail the enabled run.
async function reactionsEnabled(host: Locator) {
	const flag = process.env.PUBLIC_BITS_REACTIONS;
	const enabled =
		flag === undefined ? (await host.count()) > 0 : flag === "true";
	await expect(host).toHaveCount(Number(enabled));
	return enabled;
}

async function mockPost(page: Page, id: string, failFirstRead = false) {
	const calls: string[] = [];
	const read = `GET /api/posts/reactions?ids=${id}`;
	const write = `/api/posts/${id}/reactions/heart`;
	let voted = false;
	await page.route("/api/posts/**", (route) => {
		const request = route.request();
		const { pathname, search } = new URL(request.url());
		const call = `${request.method()} ${pathname}${search}`;
		calls.push(call);
		expect(request.postData()).toBeNull();
		if (call === read && failFirstRead && calls.length === 1)
			return route.fulfill({ status: 503, json: { error: "unavailable" } });
		if (call === `PUT ${write}`) voted = true;
		if (call === `DELETE ${write}`) voted = false;
		const item = {
			...reactionItem(0, { heart: Number(voted) }, voted ? ["heart"] : []),
			id,
		};
		return route.fulfill({ json: call === read ? { items: [item] } : item });
	});
	return { calls, read, write };
}

const enabledPosts = posts.filter((post) => post.ja?.reactionId);
const translated = enabledPosts.find((post) => post.en);
const fallback = enabledPosts.find((post) => !post.en);
for (const post of [translated, fallback]) {
	if (!post?.ja?.reactionId) continue;
	const { slug, ja, en } = post;
	const id = post.ja.reactionId;
	test(`post reactions share one identity across languages: ${slug}`, async ({
		page,
	}) => {
		const { calls, read, write } = await mockPost(page, id);
		await page.goto(postUrl(slug, "ja").pathname);
		const host = page.locator("[data-post-reactions]");
		const enabled = await reactionsEnabled(host);
		if (enabled) {
			await expect(host).toHaveAttribute("data-post-reactions", id);
			const add = host.getByRole("button", {
				name: `「${ja.title}」にリアクションを追加`,
			});
			await add.press("Enter");
			const picker = page.getByRole("dialog", { name: "リアクションを追加" });
			await expect(
				picker.getByRole("button", { name: "いいね", exact: true }),
			).toBeFocused();
			await page.keyboard.press("ArrowRight");
			await page.keyboard.press("ArrowRight");
			await expect(
				picker.getByRole("button", { name: "好き", exact: true }),
			).toBeFocused();
			await page.keyboard.press("Enter");
			await expect(
				host.getByRole("button", { name: "好き、1件", pressed: true }),
			).toBeVisible();
			await expect(add).toBeFocused();
		}

		await page.setViewportSize({ width: 320, height: 640 });
		await page.emulateMedia({ colorScheme: "dark" });
		await page.goto(postUrl(slug, "en").pathname);
		await expect(page.locator("html")).toHaveClass(/\bdark\b/);
		await expect(page.locator("#post-container h1").first()).toHaveText(
			(en ?? ja).title,
		);
		await expect(host).toHaveCount(Number(enabled));
		if (!enabled) {
			expect(calls).toEqual([]);
			return;
		}
		await expect(host).toHaveAttribute("data-post-reactions", id);
		const love = host.getByRole("button", {
			name: "Love, 1 reaction",
			pressed: true,
		});
		await expect(love).toBeVisible();
		await page.getByRole("button", { name: "Focus mode", exact: true }).click();
		await expect(host).toBeHidden();
		await page.getByRole("button", { name: "Exit focus mode" }).click();
		await expect(love).toBeVisible();
		const add = host.getByRole("button", {
			name: `Add a reaction to “${(en ?? ja).title}”`,
		});
		await love.click();
		await expect(love).toHaveCount(0);
		await expect(host.getByRole("status")).toHaveText("Removed “Love”.");
		await expect(add).toHaveText("Add a reaction");
		expect(
			await add.evaluate((el) => {
				const box = el.getBoundingClientRect();
				return box.left >= 0 && box.right <= innerWidth && box.height >= 44;
			}),
		).toBe(true);
		expect(calls).toEqual([read, `PUT ${write}`, read, `DELETE ${write}`]);
	});
}

test("post reactions retry after failure and mount once per Swup visit", async ({
	page,
}) => {
	const post = translated ?? fallback;
	if (!post?.ja?.reactionId)
		return test.skip(true, "No published post with reactions.");
	const id = post.ja.reactionId;
	const articlePath = postUrl(post.slug, "ja").pathname;
	const { calls, read } = await mockPost(page, id, true);
	await page.goto("/archive/");
	const root = page.locator("html");
	await expect(root).toHaveClass(/swup-enabled/);
	await root.evaluate((el) => el.setAttribute("data-post-visit", ""));
	const host = page.locator("[data-post-reactions]");
	const article = page.locator(`main a[href="${articlePath}"]`).first();
	await expect(article).toBeVisible();
	await expect(host).toHaveCount(0);
	expect(calls).toEqual([]);
	for (let visit = 0; visit < 2; visit++) {
		await article.click();
		await expect(page.locator("#post-container")).toBeVisible();
		if (await reactionsEnabled(host)) {
			if (visit === 0) {
				await expect(host.getByRole("status")).toContainText("利用できません");
				await expect(host.getByRole("group")).toHaveCount(0);
				await host.getByRole("button", { name: "再読み込み" }).click();
			}
			await expect(
				host.getByRole("group", { name: "リアクション" }),
			).toBeVisible();
			expect(calls).toEqual(visit === 0 ? [read, read] : [read, read, read]);
		} else {
			expect(calls).toEqual([]);
		}
		const after = calls.length;
		await page.goBack();
		await expect(page).toHaveURL("/archive/");
		await expect(article).toBeVisible();
		await expect(root).toHaveAttribute("data-post-visit", "");
		await expect(host).toHaveCount(0);
		expect(calls).toHaveLength(after);
	}
});
