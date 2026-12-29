import { get, writable } from "svelte/store";

export const DESKTOP_QUERY = "(min-width: 64rem)";

type PanelId =
	"nav-menu-panel" | "display-setting" | "search-panel" | "light-dark-panel";

// The navbar and its client-only islands survive same-language Swup visits.
export const activePanel = writable<PanelId | null>(null);

export function togglePanel(id: PanelId) {
	activePanel.update((current) => (current === id ? null : id));
}

export function closePanel(id: PanelId) {
	if (get(activePanel) === id) activePanel.set(null);
}

function controlsFor(id: PanelId) {
	return document.querySelectorAll<HTMLElement>(
		`#navbar [aria-controls="${id}"]`,
	);
}

function dismiss(id: PanelId, restoreFocus = false) {
	const panel = document.getElementById(id);
	// Move focus before making the panel inert. Desktop and mobile search
	// share a panel, but only one of their controls is visible.
	if (restoreFocus || panel?.contains(document.activeElement)) {
		const control = Array.from(controlsFor(id)).find(
			(el) => el.getClientRects().length,
		);
		control?.focus({ preventScroll: true });
	}
	closePanel(id);
}

export function initNavbarPanels() {
	const root = document.documentElement;
	if (root.hasAttribute("data-navbar-panels-ready")) return;
	root.setAttribute("data-navbar-panels-ready", "");

	// The two static buttons are rendered by Astro. Svelte owns the other
	// controls and displays its panels from the same state.
	for (const id of ["nav-menu-panel", "display-setting"] as const) {
		const button = controlsFor(id)[0];
		if (!button) continue;
		button.addEventListener("click", () => togglePanel(id));
		activePanel.subscribe((current) => {
			button.setAttribute("aria-expanded", String(current === id));
		});
	}
	const menu = document.getElementById("nav-menu-panel");
	if (menu) {
		activePanel.subscribe((current) => {
			menu.inert = current !== menu.id;
			menu.classList.toggle("float-panel-closed", menu.inert);
		});
	}

	const dismissOutside = (event: Event) => {
		const id = get(activePanel);
		const target = event.target;
		if (!id || !(target instanceof Element)) return;
		// WebKit focuses body between pressing a link and clicking it. Making
		// the panel inert on that focus event would swallow the click.
		if (event.type === "focusin" && target === document.body) return;
		if (target.closest(`#navbar [aria-controls="${id}"]`)) return;
		if (id === "search-panel" && target.closest("#search-bar")) return;
		// A same-page link or a new tab may never start a Swup visit.
		if (document.getElementById(id)?.contains(target)) {
			if (event.type !== "click" || !target.closest("a")) return;
		}
		dismiss(id);
	};
	document.addEventListener("click", dismissOutside);
	document.addEventListener("focusin", dismissOutside);

	document.addEventListener("keydown", (event) => {
		if (
			event.key !== "Escape" ||
			event.defaultPrevented ||
			event.isComposing ||
			event.repeat
		)
			return;
		const id = get(activePanel);
		if (!id) return;
		// A hover-only theme picker should never pull focus out of the page.
		if (
			event.target instanceof Element &&
			event.target !== document.body &&
			!event.target.closest("#navbar")
		) {
			closePanel(id);
			return;
		}
		event.preventDefault();
		dismiss(id, true);
	});

	const closeCurrent = () => {
		const id = get(activePanel);
		if (id) dismiss(id);
	};
	document.addEventListener("swup:visit:start", closeCurrent);
	window.matchMedia(DESKTOP_QUERY).addEventListener("change", closeCurrent);
}
