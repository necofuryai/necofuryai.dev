import assert from "node:assert/strict";
import { test } from "node:test";
import { initWebVitals } from "../../src/utils/web-vitals.ts";

function fixture() {
	const events = [];
	const win = new EventTarget();
	win.document = new EventTarget();
	win.document.title = "Article";
	win.location = new URL(
		"https://necofuryai.dev/posts/hello/?q=private#section",
	);
	win.gtag = (...args) => events.push(args);

	const callbacks = {};
	initWebVitals(win, {
		onLCP: (cb) => {
			callbacks.LCP = cb;
		},
		onINP: (cb) => {
			callbacks.INP = cb;
		},
		onCLS: (cb) => {
			callbacks.CLS = cb;
		},
	});
	return {
		win,
		events,
		measure(name, value, rating = "good", id = "first") {
			callbacks[name]({
				name,
				value,
				rating,
				id,
				entries: [{ target: "private" }],
				navigationURL: win.location.href,
			});
		},
		visibility(state) {
			win.document.visibilityState = state;
			win.document.dispatchEvent(new Event("visibilitychange"));
		},
	};
}

test("one GA4 event batches measurements and keeps the entry URL across Swup visits", () => {
	const { win, events, measure, visibility } = fixture();
	measure("LCP", 1024.6);
	win.location = new URL("https://necofuryai.dev/about/?tag=test");
	win.document.title = "About";
	win.document.dispatchEvent(new Event("astro:page-load"));
	measure("INP", 248, "needs-improvement", "another-metric");
	measure("CLS", 0.03451);
	visibility("visible");
	assert.equal(events.length, 0);
	visibility("hidden");
	assert.deepEqual(events, [
		[
			"event",
			"web_vitals",
			{
				page_location: "https://necofuryai.dev/posts/hello/",
				page_title: "Article",
				cwv_id: "first",
				lcp_ms: 1025,
				lcp_rating: "good",
				inp_ms: 248,
				inp_rating: "needs-improvement",
				cls_milli: 35,
				cls_rating: "good",
			},
		],
	]);
});

test("unsupported metrics and visits without interaction do not become zero samples", () => {
	const { events, measure, visibility } = fixture();
	measure("INP", -1);
	measure("LCP", Number.NaN);
	visibility("hidden");
	assert.equal(events.length, 0);
	visibility("visible");
	measure("CLS", 0);
	visibility("hidden");
	assert.equal(events.length, 1);
	assert.equal(events[0][2].cls_milli, 0);
	assert.equal("inp_ms" in events[0][2], false);
	assert.equal("lcp_ms" in events[0][2], false);
});

test("only a changed snapshot is sent after a tab returns and earlier values are immutable", () => {
	const { events, measure, visibility } = fixture();
	measure("LCP", 1300);
	measure("CLS", 0.1);
	visibility("hidden");
	visibility("visible");
	measure("CLS", 0.1);
	visibility("hidden");
	assert.equal(events.length, 1);
	visibility("visible");
	measure("CLS", 0.3, "poor", "cls");
	visibility("hidden");
	assert.equal(events.length, 2);
	assert.equal(events[1][2].cwv_id, events[0][2].cwv_id);
	assert.equal(events[0][2].cls_milli, 100);
	assert.equal(events[1][2].cls_milli, 300);
	assert.equal(events[1][2].lcp_ms, 1300);
});

test("a back-forward cache restore starts a separate sample at the restored route", () => {
	const { win, events, measure, visibility } = fixture();
	measure("LCP", 1400);
	win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
	visibility("hidden");
	win.location = new URL("https://necofuryai.dev/about/#links");
	win.document.title = "About";
	win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
	measure("CLS", 0, "good", "restored");
	visibility("hidden");
	assert.equal(events.length, 2);
	assert.equal(events[1][2].cwv_id, "restored");
	assert.equal(events[1][2].page_location, "https://necofuryai.dev/about/");
	assert.equal(events[1][2].page_title, "About");
	assert.equal("lcp_ms" in events[1][2], false);
});

test("a missing analytics tag does not start any observers", () => {
	initWebVitals(
		{},
		{
			onCLS: assert.fail,
			onINP: assert.fail,
			onLCP: assert.fail,
		},
	);
});
