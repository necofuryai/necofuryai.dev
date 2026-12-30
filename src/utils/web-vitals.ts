import {
	type CLSMetric,
	type INPMetric,
	type LCPMetric,
	onCLS,
	onINP,
	onLCP,
} from "web-vitals";

type Vital = CLSMetric | INPMetric | LCPMetric;
type Snapshot = Record<string, string | number>;

export function initWebVitals(
	win: Window,
	observers = { onCLS, onINP, onLCP },
) {
	const { document, gtag } = win;
	if (typeof gtag !== "function") return;

	// These metrics describe a document visit. Swup changes the URL and
	// title without restarting the browser's performance timeline.
	const entry = (): Snapshot => ({
		page_location: win.location.origin + win.location.pathname,
		page_title: document.title,
	});
	let snapshot = entry();
	let changed = false;

	function record({ name, value, rating, id }: Vital) {
		if (!Number.isFinite(value) || value < 0) return;
		const prefix = name.toLowerCase();
		const key = name === "CLS" ? "cls_milli" : `${prefix}_ms`;
		const rounded = Math.round(name === "CLS" ? value * 1000 : value);
		const grade = `${prefix}_rating`;
		if (snapshot[key] === rounded && snapshot[grade] === rating) return;
		// Reuse the first metric's ephemeral ID to deduplicate tab returns.
		snapshot.cwv_id ??= id;
		snapshot[key] = rounded;
		snapshot[grade] = rating;
		changed = true;
	}

	win.addEventListener("pageshow", (event) => {
		if (event.persisted) {
			snapshot = entry();
			changed = false;
		}
	});

	observers.onCLS(record);
	observers.onINP(record);
	observers.onLCP(record);

	// web-vitals finalizes measurements in the window capture phase.
	document.addEventListener("visibilitychange", () => {
		if (!changed || document.visibilityState !== "hidden") return;
		changed = false;
		gtag("event", "web_vitals", { ...snapshot });
	});
}
