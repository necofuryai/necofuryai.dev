import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPostViews } from "../../src/utils/ga4-post-views.ts";

const account = {
	type: "service_account",
	client_email: "test@demo.iam.gserviceaccount.com",
	private_key: "example-only",
	token_uri: "https://example.invalid/not-an-oauth-server",
};
const production = {
	WORKERS_CI: "1",
	WORKERS_CI_BRANCH: "main",
	GA4_PROPERTY_ID: "12345",
	GA4_SERVICE_ACCOUNT_JSON: JSON.stringify(account),
};
const now = new Date("2026-12-31T16:00:00Z");
const slugs = ["post", "folder/日本語", "ignored", "other"];
const row = (path, views) => ({
	dimensionValues: [{ value: path }],
	metricValues: [{ value: String(views) }],
});
const report = (rows) => ({
	rows,
	rowCount: rows.length,
	metadata: { timeZone: "Asia/Tokyo" },
});

function mock(reportData) {
	const calls = [];
	const warnings = [];
	const options = {
		now,
		signature: () => "test-signature",
		warn: (message) => warnings.push(message),
		request: async (url, init) => {
			calls.push([url, init]);
			return calls.length === 1
				? Response.json({ access_token: "test-only" })
				: Response.json(reportData);
		},
	};
	return { calls, warnings, options };
}

test("no requests for an empty site, local builds, preview branches or missing settings", async () => {
	const { options, calls, warnings } = mock(report([]));
	await loadPostViews([], production, options);
	for (const overrides of [
		{ WORKERS_CI: undefined },
		{ WORKERS_CI_BRANCH: "preview" },
		{ GA4_PROPERTY_ID: undefined, GA4_SERVICE_ACCOUNT_JSON: undefined },
	])
		assert.equal(
			await loadPostViews(slugs, { ...production, ...overrides }, options),
			undefined,
		);
	assert.deepEqual(calls, []);
	assert.deepEqual(warnings, []);
});

test("request only production article page views for the previous 30 complete property days", async () => {
	const { calls, options, warnings } = mock(report([row("/posts/post/", "5")]));
	const stats = await loadPostViews(slugs, production, options);
	assert.deepEqual(warnings, []);
	assert.equal(calls.length, 2);
	const [[authUrl, auth], [reportUrl, query]] = calls;
	assert.equal(authUrl, "https://oauth2.googleapis.com/token");
	assert.equal(
		reportUrl,
		"https://analyticsdata.googleapis.com/v1beta/properties/12345:runReport",
	);
	for (const [, init] of calls) {
		assert.equal(init.method, "POST");
		assert.equal(init.redirect, "error");
		assert.ok(init.signal instanceof AbortSignal);
	}
	assert.equal(
		auth.body.get("grant_type"),
		"urn:ietf:params:oauth:grant-type:jwt-bearer",
	);
	const [header, payload, signature] = auth.body.get("assertion").split(".");
	const decode = (value) =>
		JSON.parse(Buffer.from(value, "base64url").toString());
	assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" });
	const iat = now.getTime() / 1000;
	assert.deepEqual(decode(payload), {
		iss: account.client_email,
		scope: "https://www.googleapis.com/auth/analytics.readonly",
		aud: authUrl,
		iat,
		exp: iat + 600,
	});
	assert.equal(signature, "test-signature");
	assert.equal(query.headers.Authorization, "Bearer test-only");
	const body = JSON.parse(query.body);
	assert.deepEqual(body.dateRanges, [
		{ startDate: "30daysAgo", endDate: "yesterday" },
	]);
	assert.deepEqual(body.dimensions, [{ name: "pagePath" }]);
	assert.deepEqual(body.metrics, [{ name: "screenPageViews" }]);
	const [host, path] = body.dimensionFilter.andGroup.expressions.map(
		({ filter }) => filter,
	);
	assert.deepEqual(host, {
		fieldName: "hostName",
		stringFilter: { matchType: "EXACT", value: "necofuryai.dev" },
	});
	assert.equal(path.fieldName, "pagePath");
	assert.equal(path.stringFilter.matchType, "FULL_REGEXP");
	assert.equal(path.stringFilter.value, "/(en/)?posts/.+");
	assert.equal(stats.counts.get("post"), 5);
	// 16:00 UTC is already January 1 in the property.
	assert.equal(stats.start.toISOString(), "2026-12-02T00:00:00.000Z");
	assert.equal(stats.end.toISOString(), "2026-12-31T00:00:00.000Z");
});

test("combine both routes per published slug and drop unknown, private and malformed paths", async () => {
	const data = report([
		row("/posts/post/", 3),
		row("/en/posts/post", 2),
		row("/posts/folder/日本語/", 7),
		row("/en/posts/folder/%E6%97%A5%E6%9C%AC%E8%AA%9E/", 8),
		row("/posts/ignored/", 0),
		row("/posts/draft/", 900),
		row("/en/posts/deleted/", 800),
		...[
			"/",
			"/about/",
			"/posts/%zz/",
			"/posts/folder%2F日本語/",
			"/posts/../post/",
			"/posts/post//",
			"/posts/post/?key=value",
			"https://elsewhere.example/posts/post/",
		].map((path) => row(path, 100)),
	]);
	const { options } = mock(data);
	const stats = await loadPostViews(slugs, production, options);
	assert.deepEqual(
		[...stats.counts],
		[
			["post", 5],
			["folder/日本語", 15],
		],
	);
});

test("empty reports and daylight saving transitions do not invent counts or shift dates", async () => {
	const { options } = mock({ metadata: { timeZone: "America/Los_Angeles" } });
	const stats = await loadPostViews(slugs, production, {
		...options,
		now: new Date("2026-03-31T02:00:00Z"),
	});
	assert.equal(stats.counts.size, 0);
	assert.equal(stats.start.toISOString(), "2026-02-28T00:00:00.000Z");
	assert.equal(stats.end.toISOString(), "2026-03-29T00:00:00.000Z");
});

test("bad configuration, incomplete reports and invalid counts fail closed without leaking values", async () => {
	for (const overrides of [
		{ GA4_PROPERTY_ID: "G-EXAMPLE" },
		{ GA4_SERVICE_ACCOUNT_JSON: "invalid-fixture" },
		{
			GA4_SERVICE_ACCOUNT_JSON: JSON.stringify({
				...account,
				type: "unexpected",
			}),
		},
	]) {
		const { options, calls, warnings } = mock(report([]));
		assert.equal(
			await loadPostViews(slugs, { ...production, ...overrides }, options),
			undefined,
		);
		assert.equal(calls.length, 0);
		assert.equal(warnings.length, 1);
		assert.doesNotMatch(warnings[0], /G-EXAMPLE|invalid-fixture|example-only/);
	}
	for (const invalid of [
		{ ...report([]), rowCount: 1 },
		{ ...report([]), metadata: { timeZone: "invalid" } },
		{
			...report([]),
			metadata: { timeZone: "UTC", dataLossFromOtherRow: true },
		},
		{
			...report([]),
			metadata: { timeZone: "UTC", dataTruncationReasons: [{}] },
		},
		{ ...report([]), metadata: { timeZone: "UTC", samplingMetadatas: [{}] } },
		report([row("/posts/post/", "-1")]),
		report([row("/posts/post/", "1.5")]),
		report([
			row("/posts/post/", Number.MAX_SAFE_INTEGER),
			row("/en/posts/post/", 1),
		]),
	]) {
		const { options, warnings } = mock(invalid);
		assert.equal(await loadPostViews(slugs, production, options), undefined);
		assert.equal(warnings.length, 1);
	}
});

test("an unavailable API or signing failure never stops the build or prints credentials", async () => {
	for (const failure of ["sign", "oauth", "report", "network"]) {
		const { options, warnings } = mock(report([]));
		const original = options.request;
		if (failure === "sign")
			options.signature = () => {
				throw new Error(account.private_key);
			};
		options.request = async (url, init) => {
			if (failure === "network") throw new Error("private diagnostics");
			if (failure === "report" && url.includes("oauth2"))
				return original(url, init);
			return new Response("private diagnostics", { status: 403 });
		};
		assert.equal(await loadPostViews(slugs, production, options), undefined);
		assert.equal(warnings.length, 1);
		assert.doesNotMatch(
			warnings[0],
			/test-only|example-only|private diagnostics|gserviceaccount/,
		);
	}
});
