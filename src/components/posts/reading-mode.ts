// The line breaks change when the article leaves its narrow reading column.
// Anchor to the text near the top of the viewport, even in a long paragraph.
function readingAnchor(article: HTMLElement): Range | Element {
	const x = innerWidth / 2;
	const y = Math.max(80, innerHeight / 3);
	const element = document.elementFromPoint(x, y);
	// The footer can fill most of a short landscape viewport. The mobile
	// sidebar will come back between the article and that footer.
	if (article.getBoundingClientRect().bottom < y)
		return (
			article.querySelector(".license-container") ??
			article.querySelector(".markdown-content")?.lastElementChild ??
			article
		);
	if (!element || !article.contains(element)) return article;
	const caret = document.caretPositionFromPoint?.(x, y);
	if (!caret || !element.contains(caret.offsetNode)) return element;
	const range = document.createRange();
	range.setStart(caret.offsetNode, caret.offset);
	range.collapse(true);
	return range.getClientRects().length ? range : element;
}

function focusReadingPosition(start: HTMLElement, anchor: Range | Element) {
	// Keep subsequent Tab navigation near the reader when the entry button
	// is several screens above the current line.
	const node =
		anchor instanceof Range ? anchor.startContainer.parentElement : anchor;
	const block = node?.closest<HTMLElement>(
		"p, li, pre, h1, h2, h3, h4, h5, h6, .markdown-content, .license-container, #post-container",
	);
	if (!block || start.getBoundingClientRect().top >= 0) {
		start.focus({ preventScroll: true });
		return;
	}
	if (!block.hasAttribute("tabindex")) {
		block.tabIndex = -1;
		block.addEventListener("blur", () => block.removeAttribute("tabindex"), {
			once: true,
		});
	}
	block.focus({ preventScroll: true });
}

function setReadingMode(enabled: boolean) {
	document.documentElement.toggleAttribute("data-reading-mode", enabled);
	window.dispatchEvent(new Event("reading-mode:change"));
}

class PostReader extends HTMLElement {
	private cleanup?: () => void;

	connectedCallback() {
		const start = this.querySelector("button");
		const template = this.querySelector("template");
		const article = this.closest<HTMLElement>("#post-container");
		if (!start || !template || !article) return;
		start.onclick = () => {
			if (this.cleanup) return;
			const bar = document.importNode(template.content, true).firstElementChild;
			const exit = bar?.querySelector("button");
			if (!bar || !exit) return;
			const originalScroll = window.scrollY;
			// The animated content wrapper would make a fixed bar scroll with it.
			document.body.prepend(bar);
			setReadingMode(true);
			window.scrollTo({ top: 0, behavior: "instant" });
			exit.focus({ preventScroll: true });

			const close = () => {
				const atStart = window.scrollY <= 1;
				const anchor = readingAnchor(article);
				const top = anchor.getBoundingClientRect().top;
				// A previously chosen TOC heading may have scrolled out of view.
				const active = document.activeElement;
				const bounds = active?.getBoundingClientRect();
				const restoreFocus =
					!bounds ||
					active === document.body ||
					bar.contains(active) ||
					bounds.bottom <= bar.getBoundingClientRect().bottom ||
					bounds.top >= innerHeight;
				this.cleanup?.();
				if (atStart)
					window.scrollTo({ top: originalScroll, behavior: "instant" });
				else
					window.scrollBy({
						top: anchor.getBoundingClientRect().top - top,
						behavior: "instant",
					});
				if (restoreFocus) focusReadingPosition(start, anchor);
			};

			const onKeyDown = (event: KeyboardEvent) => {
				if (
					event.key !== "Escape" ||
					event.defaultPrevented ||
					event.isComposing ||
					event.repeat ||
					document.querySelector(".pswp, dialog[open]") ||
					document.getElementById("post-toc-panel")?.matches(":popover-open")
				)
					return;
				event.preventDefault();
				close();
			};

			exit.onclick = close;
			document.addEventListener("keydown", onKeyDown);
			this.cleanup = () => {
				document.removeEventListener("keydown", onKeyDown);
				bar.remove();
				setReadingMode(false);
				this.cleanup = undefined;
			};
		};
	}

	disconnectedCallback() {
		// Swup owns the next page's focus and scroll position.
		this.cleanup?.();
	}
}

if (!customElements.get("post-reader")) {
	customElements.define("post-reader", PostReader);
}
