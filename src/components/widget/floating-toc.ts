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
	const panel = root.querySelector("nav");
	const list = root.querySelector<HTMLElement>(".toc-links");
	if (!panel || !list) return;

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
					if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
						return;
					panel.hidePopover();
					const heading = headings[index];
					if (!heading) return;
					// Leave fragment history and scrolling to the browser.
					if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
					heading.focus({ preventScroll: true });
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

	// Match the 2xl breakpoint in MainGridLayout.
	const compact = window.matchMedia("(width < 96rem)");
	const syncLayout = () => {
		if (compact.matches) document.body.append(root);
		else root.remove();
	};
	syncLayout();
	compact.addEventListener("change", syncLayout);
	return () => {
		compact.removeEventListener("change", syncLayout);
		root.remove();
	};
}
