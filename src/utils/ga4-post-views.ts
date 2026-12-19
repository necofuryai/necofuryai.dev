// This module runs only while prerendering the site. Never import it into a
// hydrated component or emit the raw report, credentials or Google errors.
import { sign } from "node:crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const HOST = "necofuryai.dev";

export interface PostViews {
	counts: ReadonlyMap<string, number>;
	start: Date;
	end: Date;
}

type Env = Record<string, string | undefined>;
type Sign = (message: string, key: string) => string;

function encode(value: object) {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function getToken(
	credentials: string,
	now: Date,
	request: typeof fetch,
	signature: Sign,
	signal: AbortSignal,
) {
	const account = JSON.parse(credentials);
	if (
		account.type !== "service_account" ||
		typeof account.client_email !== "string" ||
		!account.client_email.endsWith(".gserviceaccount.com") ||
		typeof account.private_key !== "string"
	) {
		throw new Error("Invalid GA4 service account");
	}
	// Google's OAuth 2.0 service account flow. Both destinations are fixed,
	// irrespective of any endpoint URLs included in the credentials JSON.
	const iat = Math.floor(now.getTime() / 1000);
	const claims = {
		iss: account.client_email,
		scope: SCOPE,
		aud: TOKEN_URL,
		iat,
		exp: iat + 600,
	};
	const message = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}`;
	const response = await request(TOKEN_URL, {
		method: "POST",
		redirect: "error",
		signal,
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${message}.${signature(message, account.private_key)}`,
		}),
	});
	if (!response.ok) throw new Error("GA4 authorization failed");
	const token = (await response.json()).access_token;
	if (typeof token !== "string" || !token)
		throw new Error("Missing access token");
	return token;
}

function reportRequest() {
	return {
		dateRanges: [{ startDate: "30daysAgo", endDate: "yesterday" }],
		dimensions: [{ name: "pagePath" }],
		metrics: [{ name: "screenPageViews" }],
		dimensionFilter: {
			andGroup: {
				expressions: [
					{
						filter: {
							fieldName: "hostName",
							stringFilter: { matchType: "EXACT", value: HOST },
						},
					},
					{
						filter: {
							fieldName: "pagePath",
							stringFilter: {
								matchType: "FULL_REGEXP",
								value: "/(en/)?posts/.+",
								caseSensitive: true,
							},
						},
					},
				],
			},
		},
		limit: "250000",
	};
}

function postSlug(path: string) {
	const match = /^\/(?:en\/)?posts\/(.+?)\/?$/u.exec(path);
	if (!match) return;
	try {
		const parts = match[1].split("/").map(decodeURIComponent);
		if (
			parts.some(
				(part) =>
					!part || part === "." || part === ".." || /[\\/?#\p{Cc}]/u.test(part),
			)
		)
			return;
		return parts.join("/");
	} catch {
		// Ignore malformed URLs recorded by the analytics property.
		return;
	}
}

interface Report {
	metadata: {
		timeZone: string;
		dataLossFromOtherRow?: boolean;
		dataTruncationReasons?: unknown[];
		samplingMetadatas?: unknown[];
	};
	rowCount?: number;
	rows?: {
		dimensionValues: { value: string }[];
		metricValues: { value: string }[];
	}[];
}

function aggregate(
	report: Report,
	published: Set<string>,
	now: Date,
): PostViews {
	const { rows = [], rowCount = 0, metadata } = report;
	if (
		!Array.isArray(rows) ||
		rows.length !== rowCount ||
		metadata.dataLossFromOtherRow ||
		metadata.dataTruncationReasons?.length ||
		metadata.samplingMetadatas?.length ||
		!metadata.timeZone
	) {
		throw new Error("Incomplete GA4 report");
	}
	const counts = new Map<string, number>();
	for (const row of rows) {
		const slug = postSlug(row.dimensionValues[0].value);
		if (!slug || !published.has(slug)) continue;
		const value = row.metricValues[0].value;
		if (!/^\d+$/u.test(value)) throw new Error("Invalid view count");
		const count = (counts.get(slug) ?? 0) + Number(value);
		if (!Number.isSafeInteger(count)) throw new Error("Invalid view count");
		if (count) counts.set(slug, count);
	}
	// Relative dates refer to the GA4 property's local calendar. Use UTC only
	// for date arithmetic and rendering so a DST boundary never costs a day.
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: metadata.timeZone,
		year: "numeric",
		month: "numeric",
		day: "numeric",
	}).formatToParts(now);
	const number = (type: string) =>
		Number(parts.find((part) => part.type === type)?.value);
	const day = Date.UTC(number("year"), number("month") - 1, number("day"));
	if (!Number.isFinite(day)) throw new Error("Invalid report date");
	return {
		counts,
		start: new Date(day - 30 * 86_400_000),
		end: new Date(day - 86_400_000),
	};
}

export async function loadPostViews(
	slugs: string[],
	env: Env,
	{
		request = fetch,
		signature = (message: string, key: string) =>
			sign("RSA-SHA256", Buffer.from(message), key).toString("base64url"),
		now = new Date(),
		warn = console.warn,
	} = {},
): Promise<PostViews | undefined> {
	if (
		!slugs.length ||
		env.WORKERS_CI !== "1" ||
		env.WORKERS_CI_BRANCH !== "main"
	)
		return;
	const { GA4_PROPERTY_ID: property, GA4_SERVICE_ACCOUNT_JSON: credentials } =
		env;
	if (!property && !credentials) return;
	if (!property || !/^[1-9]\d*$/u.test(property) || !credentials) {
		warn(
			"[GA4] Incomplete property or service account configuration. Omitting view counts.",
		);
		return;
	}
	try {
		const signal = AbortSignal.timeout(12_000);
		const token = await getToken(credentials, now, request, signature, signal);
		const response = await request(
			`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
			{
				method: "POST",
				redirect: "error",
				signal,
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(reportRequest()),
			},
		);
		if (!response.ok) throw new Error("Report request failed");
		return aggregate(await response.json(), new Set(slugs), now);
	} catch {
		warn("[GA4] Could not read the page-view report. Omitting view counts.");
	}
}
