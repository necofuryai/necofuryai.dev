import type { Swup } from "@swup/astro/client";
import { prepareNavbarForVisit } from "./scroll-controls";
import { localizedPath, pathsEqual, url } from "./url-utils";

function setTransitionLayout(active: boolean) {
	document
		.getElementById("page-height-extend")
		?.classList.toggle("hidden", !active);
	document
		.getElementById("toc-wrapper")
		?.classList.toggle("toc-not-ready", active);
}

// Import the binding code and its styles only when this visit has zoomable
// images. Swup must not wait for the download before finishing navigation.
function bindGallery() {
	const gallery = document.querySelectorAll<HTMLImageElement>(
		".custom-md img, #post-cover img",
	);
	if (!gallery.length) return;

	const loading = new AbortController();
	let dispose: (() => void) | undefined;
	let requested: HTMLImageElement | undefined;
	// An image can already be clickable while the module is in flight.
	for (const image of gallery) {
		image.addEventListener(
			"click",
			(event) => {
				if (
					event.button ||
					event.ctrlKey ||
					event.metaKey ||
					event.altKey ||
					event.shiftKey
				)
					return;
				event.preventDefault();
				requested = image;
			},
			{ signal: loading.signal },
		);
	}
	import("./image-lightbox")
		.then(({ initImageLightbox }) => {
			if (loading.signal.aborted) return;
			loading.abort();
			dispose = initImageLightbox(gallery, requested);
		})
		.catch((error) => {
			loading.abort();
			console.error("Could not load image lightbox", error);
		});
	return () => {
		loading.abort();
		dispose?.();
	};
}

function registerHooks(swup: Swup) {
	const build = document.documentElement.dataset.siteBuild;
	swup.hooks.before(
		"content:replace",
		(visit) => {
			if (visit.to.document?.documentElement.dataset.siteBuild === build)
				return;
			// Stop before the head plugin replaces the current CSS.
			visit.ignore();
			if (visit.history.popstate) {
				window.location.reload();
				return;
			}
			// Swup already put the destination in history. Restore the outgoing
			// URL on that entry so replace() performs a real navigation even
			// with a fragment. A reload can restore the previous scroll offset.
			const destination = window.location.href;
			history.replaceState(history.state, "", visit.from.url);
			window.location.replace(destination);
		},
		{ priority: -1 },
	);

	let transitionTimer: number | undefined;
	swup.hooks.on("link:click", prepareNavbarForVisit);

	swup.hooks.on("content:replace", () => {
		document.getElementById("content-wrapper")?.classList.add("swup-visit");
	});

	swup.hooks.on("visit:start", (visit) => {
		const path = new URL(visit.to.url, location.href).pathname;
		document.body.classList.toggle(
			"lg:is-home",
			pathsEqual(localizedPath(path, "ja"), url("/")),
		);
		window.clearTimeout(transitionTimer);
		setTransitionLayout(visit.animation.animate);
	});

	swup.hooks.before("content:scroll", (visit) => {
		// The preference may have changed while the next document was loading.
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			visit.scroll.animate = false;
			setTransitionLayout(false);
		}
	});

	swup.hooks.on("visit:end", (visit) => {
		if (visit.animation.animate) {
			transitionTimer = window.setTimeout(
				() => setTransitionLayout(false),
				200,
			);
		}
	});

	let disposeGallery = bindGallery();
	swup.hooks.before("content:replace", () => {
		disposeGallery?.();
		disposeGallery = undefined;
	});
	swup.hooks.on("page:view", () => {
		disposeGallery ??= bindGallery();
	});
}

// Swup can accept a click or history visit before it emits swup:enable.
// In that case visit:start still precedes the first page fetch.
export function initSwupLifecycle() {
	if (window.swup?.hooks) {
		registerHooks(window.swup);
		return;
	}

	const pending = new AbortController();
	const start = () => {
		if (!window.swup) return;
		pending.abort();
		registerHooks(window.swup);
	};
	document.addEventListener("swup:enable", start, { signal: pending.signal });
	document.addEventListener("swup:visit:start", start, {
		signal: pending.signal,
	});
}
