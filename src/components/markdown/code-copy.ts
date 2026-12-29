// Each Expressive Code frame owns its button, including inside a tab group.
// Swup can replace a frame while the clipboard permission prompt is open.
class CodeCopy extends HTMLElement {
	connectedCallback() {
		const button = this.querySelector("button");
		const status = this.querySelector('[role="status"]');
		const code = this.closest("pre")?.querySelector("code");
		// Sorting Bits reconnects existing frames. Keep the handler and its timer.
		if (!button || button.onclick || !status || !code) return;
		const locale =
			this.closest<HTMLElement>("[data-ui-locale]")?.dataset.uiLocale ??
			document.documentElement.lang;
		this.lang = locale;
		const english = locale === "en";
		button.setAttribute("aria-label", english ? "Copy code" : "コードをコピー");

		let reset: number | undefined;
		const clear = () => {
			button.classList.remove("success");
			status.textContent = "";
		};
		button.onclick = async () => {
			if (button.hasAttribute("aria-busy") || this.closest("[hidden]")) return;
			window.clearTimeout(reset);
			clear();
			button.setAttribute("aria-busy", "true");

			// Keep collapsed lines and indentation, skipping line numbers and
			// the synthetic summary Expressive Code adds to each section.
			const text = Array.from(
				code.querySelectorAll(".code:not(summary *)"),
				(line) => (line.textContent === "\n" ? "" : line.textContent),
			).join("\n");
			try {
				await navigator.clipboard.writeText(text);
				if (!this.isConnected) return;
				button.classList.add("success");
				status.textContent = english ? "Copied" : "コピーしました";
			} catch {
				if (!this.isConnected) return;
				status.textContent = english ? "Copy failed" : "コピーできませんでした";
			} finally {
				button.removeAttribute("aria-busy");
			}
			reset = window.setTimeout(
				clear,
				button.classList.contains("success") ? 2000 : 5000,
			);
		};
	}
}

if (!customElements.get("code-copy")) {
	customElements.define("code-copy", CodeCopy);
}
