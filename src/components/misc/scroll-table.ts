// The static tabindex lets keyboard users scroll without JavaScript.
// Skip tables that fit, even when a Bit expands or reading mode changes.
class ScrollTable extends HTMLElement {
	private observer?: ResizeObserver;

	connectedCallback() {
		const viewport = this.querySelector<HTMLElement>(".table-viewport");
		const table = this.querySelector("table");
		const hint = this.querySelector<HTMLElement>(".table-hint");
		if (!viewport || !table || !hint || !("ResizeObserver" in window)) return;

		// Keep the hint outside the observed viewport so toggling it doesn't
		// resize the box that triggered the callback.
		this.observer = new ResizeObserver(() => {
			const overflows = viewport.scrollWidth > viewport.clientWidth;
			hint.hidden = !overflows;
			if (overflows) viewport.tabIndex = 0;
			else viewport.removeAttribute("tabindex");
		});
		this.observer.observe(viewport);
		this.observer.observe(table);
	}

	disconnectedCallback() {
		this.observer?.disconnect();
	}
}

if (!customElements.get("scroll-table")) {
	customElements.define("scroll-table", ScrollTable);
}
