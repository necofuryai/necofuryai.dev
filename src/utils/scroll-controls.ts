import {
	BANNER_HEIGHT,
	BANNER_HEIGHT_EXTEND,
	BANNER_HEIGHT_HOME,
	MAIN_PANEL_OVERLAPS_BANNER_HEIGHT,
} from "../constants/constants";

const NAVBAR_HEIGHT = 72;
const GAP = 16;

function scrollTop() {
	return Math.max(document.body.scrollTop, document.documentElement.scrollTop);
}

// Scrolling and Swup can hide the wide TOC independently. Keep it out of
// the Tab order until both the banner and the page transition are gone.
export function setTocHidden(
	reason: "toc-hide" | "toc-not-ready",
	hidden: boolean,
) {
	const toc = document.getElementById("toc-wrapper");
	if (!toc || toc.classList.contains(reason) === hidden) return;
	if (hidden && toc.contains(document.activeElement)) {
		document.getElementById("swup-container")?.focus({ preventScroll: true });
	}
	toc.classList.toggle(reason, hidden);
	toc.inert = toc.matches(".toc-hide, .toc-not-ready");
}

// The homepage banner shrinks as soon as a visit starts. Hide the navbar
// before it can overlap the incoming content.
export function prepareNavbarForVisit() {
	if (
		!document.getElementById("banner-wrapper") ||
		!document.body.classList.contains("lg:is-home")
	)
		return;
	const threshold =
		(window.innerHeight * BANNER_HEIGHT) / 100 - NAVBAR_HEIGHT - GAP;
	if (scrollTop() >= Math.max(1, threshold))
		document.getElementById("navbar-wrapper")?.classList.add("navbar-hidden");
}

export function initScrollControls() {
	const backToTop = document.getElementById("back-to-top-btn");
	const navbar = document.getElementById("navbar-wrapper");
	const banner = document.getElementById("banner");

	function update() {
		const top = scrollTop();
		const pastBanner = top > (window.innerHeight * BANNER_HEIGHT) / 100;
		backToTop?.classList.toggle("hide", !pastBanner);
		if (!banner) return;
		setTocHidden("toc-hide", !pastBanner);
		const wideHome =
			window.innerWidth >= 1024 &&
			document.body.classList.contains("lg:is-home");
		const height = wideHome ? BANNER_HEIGHT_HOME : BANNER_HEIGHT;
		const threshold =
			(window.innerHeight * height) / 100 -
			NAVBAR_HEIGHT -
			MAIN_PANEL_OVERLAPS_BANNER_HEIGHT * 16 -
			GAP;
		// In a short landscape viewport the threshold can fall above the
		// document. Keep the navbar reachable at the top of the page.
		navbar?.classList.toggle("navbar-hidden", top >= Math.max(1, threshold));
	}

	window.addEventListener("scroll", update, { passive: true });
	window.addEventListener("resize", () => {
		// Match the 4px rounding used before first paint in Layout.astro.
		const offset = Math.floor(
			window.innerHeight * (BANNER_HEIGHT_EXTEND / 100),
		);
		document.documentElement.style.setProperty(
			"--banner-height-extend",
			`${offset - (offset % 4)}px`,
		);
		update();
	});
	update();
}
