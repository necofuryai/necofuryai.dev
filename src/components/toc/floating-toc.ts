// Mirror the wide TOC's already filtered links. Swup replaces #toc together
// with main, so the owner and its floating controls share a lifetime.
export function mountFloatingTOC(
	owner: HTMLElement,
	entries: HTMLAnchorElement[],
	headings: (HTMLElement | undefined)[],
) {
	const template = owner.querySelector<HTMLTemplateElement>(
		"template[data-floating-toc]",
	);
	if (
		!template ||
		entries.length < 2 ||
		!("showPopover" in HTMLElement.prototype)
	)
		return;

	const root = document.importNode(template.content, true).firstElementChild;
	if (!(root instanceof HTMLElement)) return;
	const trigger = root.querySelector("button");
	const panel = root.querySelector("nav");
	const list = root.querySelector<HTMLElement>(".toc-links");
	if (!trigger || !panel || !list) return;

	// WebKit does not focus buttons on pointer clicks. Give the native
	// popover a return target before it moves focus to the current section.
	trigger.addEventListener("click", () =>
		trigger.focus({ preventScroll: true }),
	);

	// Long posts can have many headings. Only create a second set of links
	// if the reader actually opens the floating panel.
	const links: HTMLAnchorElement[] = [];
	panel.addEventListener(
		"beforetoggle",
		() => {
			entries.forEach((entry, index) => {
				const link = entry.cloneNode(true) as HTMLAnchorElement;
				link.setAttribute("data-no-swup", "");
				link.firstElementChild?.setAttribute("aria-hidden", "true");
				link.addEventListener("click", (event) => {
					if (
						event.defaultPrevented ||
						event.button !== 0 ||
						event.ctrlKey ||
						event.metaKey ||
						event.altKey ||
						event.shiftKey
					)
						return;
					panel.hidePopover();
					const heading = headings[index];
					if (!heading) return;
					if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
					heading.focus({ preventScroll: true });
					// A native fragment entry preserves :target and the Back step,
					// but drops the state Swup needs when returning from another page.
					const state = history.state;
					if (state?.source === "swup" && location.hash !== link.hash) {
						event.preventDefault();
						location.hash = link.hash;
						const url = location.pathname + location.search + location.hash;
						history.replaceState({ ...state, url }, "");
					}
				});
				links.push(link);
			});
			list.append(...links);
		},
		{ once: true },
	);

	panel.addEventListener("toggle", () => {
		if (!panel.matches(":popover-open")) return;
		// At the end of the page the fragment may never reach the scroll
		// margin. Count that heading too, without following a stale hash
		// once the reader has scrolled into a later section.
		const first = headings[0];
		const start = first
			? Number.parseFloat(getComputedStyle(first).scrollMarginTop)
			: 0;
		const atEnd =
			window.scrollY + window.innerHeight >=
			document.documentElement.scrollHeight - 1;
		const current = Math.max(
			0,
			headings.findLastIndex(
				(heading) =>
					heading &&
					(Math.round(heading.getBoundingClientRect().top) <= start ||
						(atEnd && heading.matches(":target"))),
			),
		);
		links.forEach((link, i) => {
			if (i === current) link.setAttribute("aria-current", "location");
			else link.removeAttribute("aria-current");
		});
		links[current].focus({ preventScroll: true });
		list.scrollTop =
			links[current].offsetTop -
			(list.clientHeight - links[current].offsetHeight) / 2;
	});

	// Reading mode replaces the wide TOC with the same on-demand panel.
	const compact = window.matchMedia("(width < 96rem)");
	const syncLayout = () => {
		const target =
			document.querySelector("[data-reader-toc]") ??
			(compact.matches ? document.body : null);
		if (!target) root.remove();
		else if (root.parentElement !== target) target.append(root);
	};
	syncLayout();
	compact.addEventListener("change", syncLayout);
	window.addEventListener("reading-mode:change", syncLayout);
	return () => {
		compact.removeEventListener("change", syncLayout);
		window.removeEventListener("reading-mode:change", syncLayout);
		root.remove();
	};
}
