import "overlayscrollbars/overlayscrollbars.css";
import type { OverlayScrollbars } from "overlayscrollbars";

// Check an independent scroll box. The root scrollbar is hidden during
// initialization, and a short page may not overflow at all.
function hasOverlayScrollbars() {
	const probe = document.createElement("div");
	probe.style.cssText =
		"position:fixed;visibility:hidden;overflow:scroll;width:100px;height:100px";
	document.body.append(probe);
	const overlaid =
		probe.offsetWidth === probe.clientWidth ||
		probe.offsetHeight === probe.clientHeight;
	probe.remove();
	return overlaid;
}

async function loadScrollbars() {
	const { OverlayScrollbars } = await import("overlayscrollbars");
	return OverlayScrollbars;
}

function initFormulaScrollbar(
	create: typeof OverlayScrollbars,
	target: HTMLElement,
	viewport: HTMLElement,
) {
	// Keep the server-rendered element as the keyboard scroll target.
	return create(
		{ target, elements: { viewport } },
		{
			scrollbars: {
				theme: "scrollbar-base scrollbar-auto",
				autoHide: "leave",
				autoHideDelay: 500,
				autoHideSuspend: false,
			},
		},
		{
			updated(instance) {
				viewport.tabIndex = instance.state().hasOverflow.x ? 0 : -1;
			},
		},
	);
}

// Only set up formula scrollbars near the viewport. Swup replaces the
// article, so its observer and instances must not outlive the current page.
function watchFormulas() {
	const formulas = document.querySelectorAll<HTMLElement>(
		"main .katex-display-container",
	);
	if (!formulas.length) return;
	const instances: OverlayScrollbars[] = [];
	let disposed = false;
	const observer = new IntersectionObserver(
		(entries) => {
			for (const { target, isIntersecting } of entries) {
				if (!isIntersecting || !target.isConnected) continue;
				observer.unobserve(target);
				const viewport = target.querySelector<HTMLElement>(".katex-viewport");
				if (!(target instanceof HTMLElement) || !viewport) continue;
				loadScrollbars()
					.then((create) => {
						// A Swup visit can finish while the module is in flight.
						if (!disposed && target.isConnected)
							instances.push(initFormulaScrollbar(create, target, viewport));
					})
					.catch((error) =>
						console.error("Could not enhance formula scrolling", error),
					);
			}
		},
		{ rootMargin: "100px", threshold: 0.1 },
	);
	for (const formula of formulas) observer.observe(formula);
	document.addEventListener(
		"astro:before-swap",
		() => {
			disposed = true;
			observer.disconnect();
			for (const instance of instances) instance.destroy();
		},
		{ once: true },
	);
}

function useNativeScrollbars() {
	document.documentElement.removeAttribute("data-overlayscrollbars-initialize");
	document.body.removeAttribute("data-overlayscrollbars-initialize");
}

function initBodyScrollbar(create: typeof OverlayScrollbars) {
	create(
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
}

export function initContentOverflow() {
	// The body persists across Swup visits. Skip the download when
	// OverlayScrollbars would cancel initialization for native overlays.
	if (hasOverlayScrollbars()) {
		useNativeScrollbars();
	} else {
		loadScrollbars()
			.then(initBodyScrollbar)
			.catch((error) => {
				useNativeScrollbars();
				console.error("Could not enhance page scrolling", error);
			});
	}
	watchFormulas();
	document.addEventListener("astro:after-swap", watchFormulas);
}
