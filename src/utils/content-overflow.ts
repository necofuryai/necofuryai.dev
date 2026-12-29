import "overlayscrollbars/overlayscrollbars.css";
import { OverlayScrollbars } from "overlayscrollbars";

// Only set up formula scrollbars near the viewport. Swup replaces the
// article, so its observer and instances must not outlive the current page.
function watchFormulas() {
	const formulas = document.querySelectorAll<HTMLElement>(
		"main .katex-display",
	);
	if (!formulas.length) return;
	const instances: OverlayScrollbars[] = [];
	const observer = new IntersectionObserver(
		(entries) => {
			for (const { target, isIntersecting } of entries) {
				if (!isIntersecting || !target.isConnected) continue;
				observer.unobserve(target);
				const container = document.createElement("div");
				container.className = "katex-display-container";
				container.setAttribute(
					"aria-label",
					"scrollable container for formulas",
				);
				target.before(container);
				container.append(target);
				instances.push(
					OverlayScrollbars(container, {
						scrollbars: {
							theme: "scrollbar-base scrollbar-auto",
							autoHide: "leave",
							autoHideDelay: 500,
							autoHideSuspend: false,
						},
					}),
				);
			}
		},
		{ rootMargin: "100px", threshold: 0.1 },
	);
	for (const formula of formulas) observer.observe(formula);
	document.addEventListener(
		"astro:before-swap",
		() => {
			observer.disconnect();
			for (const instance of instances) instance.destroy();
		},
		{ once: true },
	);
}

export function initContentOverflow() {
	// The body persists across Swup visits.
	OverlayScrollbars(
		{ target: document.body, cancel: { nativeScrollbarsOverlaid: true } },
		{
			scrollbars: {
				theme: "scrollbar-base scrollbar-auto py-1",
				autoHide: "move",
				autoHideDelay: 500,
				autoHideSuspend: false,
			},
		},
	);
	watchFormulas();
	document.addEventListener("astro:after-swap", watchFormulas);
}
