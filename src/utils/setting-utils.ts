import {
	AUTO_MODE,
	DARK_MODE,
	DARK_MODE_QUERY,
	DEFAULT_THEME,
	LIGHT_MODE,
} from "@constants/constants.ts";
import type { LIGHT_DARK_MODE } from "@/types/config";

// Layout reads storage once before paint. The root element then holds the
// live preferences shared by the navbar islands for the entire document.
function saveSetting(
	key: "theme" | "hue" | "hideBannerStars",
	value: string | null,
) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// The change is already visible, even with blocked or full storage.
	}
}

export function getDefaultHue(): number {
	const fallback = "250";
	const configCarrier = document.getElementById("config-carrier");
	return Number.parseInt(configCarrier?.dataset.hue || fallback, 10);
}

export function getHue(): number {
	const hue = document.documentElement.style.getPropertyValue("--hue");
	return hue ? Number(hue) : getDefaultHue();
}

export function setHue(hue: number): void {
	document.documentElement.style.setProperty("--hue", String(hue));
	saveSetting("hue", String(hue));
}

export function getStarsVisible(): boolean {
	return !document.documentElement.hasAttribute("data-hide-stars");
}

export function setStarsVisible(visible: boolean): void {
	document.documentElement.toggleAttribute("data-hide-stars", !visible);
	saveSetting("hideBannerStars", visible ? null : "true");
}

export function getTheme(): LIGHT_DARK_MODE {
	const theme = document.documentElement.dataset.colorMode;
	return theme === LIGHT_MODE || theme === DARK_MODE || theme === AUTO_MODE
		? theme
		: DEFAULT_THEME;
}

function applyTheme(theme: LIGHT_DARK_MODE): void {
	const root = document.documentElement;
	root.dataset.colorMode = theme;
	root.classList.toggle(
		"dark",
		theme === DARK_MODE ||
			(theme === AUTO_MODE && window.matchMedia(DARK_MODE_QUERY).matches),
	);
}

export function setTheme(theme: LIGHT_DARK_MODE): void {
	applyTheme(theme);
	saveSetting("theme", theme);
}

export function watchSystemTheme() {
	const preference = window.matchMedia(DARK_MODE_QUERY);
	const sync = () => {
		if (getTheme() === AUTO_MODE) applyTheme(AUTO_MODE);
	};
	preference.addEventListener("change", sync);
	// The system preference may have changed between first paint and hydration.
	sync();
	return () => preference.removeEventListener("change", sync);
}
