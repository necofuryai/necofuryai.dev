let groupId = 0;

// Swup inserts fresh elements on navigation. Keep all listeners on the
// buttons so removing a group also releases its state.
class CodeTabs extends HTMLElement {
	connectedCallback() {
		if (this.querySelector(":scope > [role=tablist]")) return;
		const panels = Array.from(
			this.querySelectorAll<HTMLElement>(":scope > div"),
		);
		const labels = panels.map(
			(panel) => panel.querySelector(":scope > strong")?.textContent,
		);
		if (panels.length < 2 || labels.some((label) => !label)) return;

		const id = `code-tabs:${++groupId}`;
		const english =
			this.closest("[data-ui-locale]")?.getAttribute("data-ui-locale") === "en";
		const list = document.createElement("div");
		list.setAttribute("role", "tablist");
		list.setAttribute("aria-label", english ? "Code examples" : "コード例");

		const tabs = panels.map((panel, index) => {
			const tab = document.createElement("button");
			tab.type = "button";
			tab.id = `${id}-tab-${index}`;
			tab.textContent = labels[index] ?? "";
			tab.setAttribute("role", "tab");
			panel.id = `${id}-panel-${index}`;
			panel.tabIndex = 0;
			panel.setAttribute("role", "tabpanel");
			panel.setAttribute("aria-labelledby", tab.id);
			panel
				.querySelector(".copy-btn")
				?.setAttribute("aria-label", english ? "Copy code" : "コードをコピー");
			tab.setAttribute("aria-controls", panel.id);
			tab.addEventListener("click", () => select(index, true));
			tab.addEventListener("keydown", (event) => {
				if (event.altKey || event.ctrlKey || event.metaKey) return;
				const count = panels.length;
				let next: number;
				switch (event.key) {
					case "ArrowLeft":
						next = (index + count - 1) % count;
						break;
					case "ArrowRight":
						next = (index + 1) % count;
						break;
					case "Home":
						next = 0;
						break;
					case "End":
						next = count - 1;
						break;
					default:
						return;
				}
				event.preventDefault();
				select(next, true);
			});
			return tab;
		});

		function select(index: number, focus = false) {
			tabs.forEach((tab, i) => {
				tab.setAttribute("aria-selected", String(i === index));
				tab.tabIndex = i === index ? 0 : -1;
				panels[i].hidden = i !== index;
			});
			if (focus) {
				tabs[index].focus({ preventScroll: true });
				tabs[index].scrollIntoView({ block: "nearest", inline: "nearest" });
			}
		}

		select(0);
		list.append(...tabs);
		this.prepend(list);
	}
}

if (!customElements.get("code-tabs")) {
	customElements.define("code-tabs", CodeTabs);
}
