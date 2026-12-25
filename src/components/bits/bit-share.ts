import { bitText } from "../../i18n/bits";
import { nativeShareData } from "../../utils/share";

class BitShare extends HTMLElement {
	connectedCallback() {
		const button = this.querySelector("button");
		const label = this.querySelector("span");
		const error = this.querySelector("p");
		const input = this.querySelector("input");
		// Sorting reconnects the same card. Keep its handler and copy state.
		if (!button || button.onclick || !label || !error || !input) return;
		const { shareTitle: title, shareUrl: url } = button.dataset;
		if (!title || !url) return;
		const text = bitText[this.lang === "en" ? "en" : "ja"];
		let data = nativeShareData(title, url);
		let busy = false;
		let reset: number | undefined;

		const renderAction = () => {
			button.toggleAttribute("data-copy", !data);
			button.setAttribute(
				"aria-label",
				data ? text.shareBit(title) : text.copyBit(title),
			);
			label.textContent = data ? text.share : text.copy;
		};
		renderAction();
		button.hidden = false;
		button.onclick = async () => {
			if (busy) return;
			busy = true;
			try {
				if (data) {
					await navigator.share(data);
					return;
				}
				await navigator.clipboard.writeText(url);
				input.hidden = true;
				error.textContent = "";
				label.textContent = text.copied;
				window.clearTimeout(reset);
				reset = window.setTimeout(renderAction, 2000);
			} catch (cause) {
				if (data) {
					if (cause instanceof Error && cause.name === "AbortError") return;
					data = undefined;
					renderAction();
					error.textContent = text.shareError;
				} else if (this.isConnected) {
					window.clearTimeout(reset);
					renderAction();
					error.textContent = text.copyError;
					input.value = url;
					input.hidden = false;
					input.focus();
					input.select();
				}
			} finally {
				busy = false;
			}
		};
	}
}

if (!customElements.get("bit-share")) {
	customElements.define("bit-share", BitShare);
}
