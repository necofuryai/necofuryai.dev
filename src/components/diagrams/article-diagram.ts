import type { Component } from "svelte";
import type { Locale } from "../../i18n/translation";
import type { DiagramId } from "../../utils/diagrams/registry";

const loaders = {
	"pipeline-timeline": () => import("./PipelineTimeline.svelte"),
} satisfies Record<
	DiagramId,
	() => Promise<{ default: Component<{ locale: Locale }> }>
>;

// Swup replaces main. Each element owns its observer and its Svelte instance,
// even when a reader leaves the page while the module is still loading.
class ArticleDiagram extends HTMLElement {
	private dispose?: () => void;

	connectedCallback() {
		const id = this.dataset.diagram;
		if (!id || !Object.hasOwn(loaders, id)) return;
		const locale =
			this.closest("[data-ui-locale]")?.getAttribute("data-ui-locale") === "en"
				? "en"
				: "ja";
		let cancelled = false;
		let cleanup: (() => void) | undefined;
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				observer.disconnect();
				Promise.all([import("svelte"), loaders[id as DiagramId]()])
					.then(([{ mount, unmount }, { default: Diagram }]) => {
						if (cancelled) return;
						const fallback = [...this.childNodes];
						const target = document.createElement("div");
						const instance = mount(Diagram, { target, props: { locale } });
						this.replaceChildren(target);
						cleanup = () => {
							void unmount(instance);
							this.replaceChildren(...fallback);
						};
					})
					.catch((error) => {
						if (!cancelled)
							console.error("Could not load the interactive diagram", error);
					});
			},
			{ rootMargin: "400px" },
		);
		observer.observe(this);
		this.dispose = () => {
			cancelled = true;
			observer.disconnect();
			cleanup?.();
		};
	}

	disconnectedCallback() {
		this.dispose?.();
		this.dispose = undefined;
	}
}

if (!customElements.get("article-diagram")) {
	customElements.define("article-diagram", ArticleDiagram);
}
