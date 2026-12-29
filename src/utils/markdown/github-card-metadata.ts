import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "astro/zod";
import { isGitHubRepo } from "./github-card.ts";

const day = 24 * 60 * 60 * 1000;

// Strip unused response fields before writing anything to disk.
const repository = z.object({
	full_name: z.string(),
	private: z.literal(false),
	description: z.string().trim().nullish(),
	stargazers_count: z.number().int().nonnegative(),
	forks_count: z.number().int().nonnegative(),
	language: z.string().trim().nullish(),
	license: z.object({ spdx_id: z.string().trim().nullish() }).nullish(),
});
type Repository = z.infer<typeof repository>;
const snapshot = z.object({
	fetchedAt: z.number().int().nonnegative(),
	data: repository.nullable(),
});

export function canFetchGitHubCards(env: NodeJS.ProcessEnv) {
	if (env.WORKERS_CI === "1") return env.WORKERS_CI_BRANCH === "main";
	return !env.CI && env.GITHUB_CARDS_FETCH === "1";
}

async function readSnapshot(file: string, key: string, now: number) {
	try {
		const cached = snapshot.parse(JSON.parse(await readFile(file, "utf8")));
		if (cached.data && cached.data.full_name.toLowerCase() !== key) return;
		const age = now - cached.fetchedAt;
		if (age >= 0 && age < 7 * day) return { age, data: cached.data };
	} catch {
		// A missing or unreadable build cache is a normal cold start.
	}
}

async function saveSnapshot(
	file: string,
	data: Repository | null,
	fetchedAt: number,
) {
	try {
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, JSON.stringify({ fetchedAt, data }));
	} catch {
		console.warn("[github-cards] Could not save the build cache.");
	}
}

// One queue per static build. Concurrent Japanese/English pages, fallbacks
// and Bit list/detail pages share both successful and failed requests.
export function createGitHubCardLoader({
	cacheDir = ".astro/github-cards",
	request = fetch,
	now = Date.now,
} = {}) {
	const pending = new Map<string, Promise<Repository | null>>();
	let queue = Promise.resolve();
	let stopRequests = false;

	async function load(key: string) {
		const file = join(cacheDir, `${key}.json`);
		const cached = await readSnapshot(file, key, now());
		if (cached && cached.age < day) return cached.data;
		const fallback = cached?.data ?? null;
		if (stopRequests) return fallback;

		const signal = AbortSignal.timeout(4000);
		try {
			const response = await request(`https://api.github.com/repos/${key}`, {
				headers: {
					Accept: "application/vnd.github+json",
					"User-Agent": "necofuryai.dev",
					"X-GitHub-Api-Version": "2026-03-10",
				},
				redirect: "error",
				signal,
			});
			stopRequests =
				response.status === 403 ||
				response.status === 429 ||
				response.headers.get("x-ratelimit-remaining") === "0";
			if (response.status === 404 || response.status === 410) {
				// Do not restore a previously public repository after removal.
				await saveSnapshot(file, null, now());
				return null;
			}
			if (!response.ok) throw new Error("Repository unavailable");
			const payload = await response.json();
			if (
				payload?.private === true ||
				(typeof payload?.full_name === "string" &&
					payload.full_name.toLowerCase() !== key)
			) {
				await saveSnapshot(file, null, now());
				return null;
			}
			const data = repository.parse(payload);
			await saveSnapshot(file, data, now());
			return data;
		} catch {
			if (signal.aborted) stopRequests = true;
			console.warn(
				`[github-cards] ${key}: using ${fallback ? "cached metadata" : "a link"}.`,
			);
			return fallback;
		}
	}

	return (repo: string) => {
		if (!isGitHubRepo(repo)) return Promise.resolve(null);
		const key = repo.toLowerCase();
		const existing = pending.get(key);
		if (existing) return existing;
		const result = queue.then(() => load(key));
		pending.set(key, result);
		queue = result.then(() => {});
		return result;
	};
}

export const getGitHubCard = createGitHubCardLoader();
