import type { Swup } from "@swup/astro/client";
import { initImageLightbox } from "./image-lightbox";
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

function registerHooks(swup: Swup) {
	let transitionTimer: number | undefined;
	swup.hooks.on("link:click", () => {
		document.documentElement.style.setProperty("--content-delay", "0ms");
		prepareNavbarForVisit();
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

	initImageLightbox(swup);
}

// @swup/astro starts on idle. Swup dispatches swup:enable after assigning
// window.swup, unless the layout script itself arrived after initialization.
export function initSwupLifecycle() {
	if (window.swup?.hooks) {
		registerHooks(window.swup);
	} else {
		document.addEventListener(
			"swup:enable",
			() => {
				if (window.swup) registerHooks(window.swup);
			},
			{ once: true },
		);
	}
}
