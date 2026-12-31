import { REACTIONS, type Reaction } from "../../constants/reactions";
import { reactionText } from "../../i18n/reactions";
import { getReactions } from "../../utils/reactions/client";

const codes = Object.keys(REACTIONS) as Reaction[];

class PostCardList extends HTMLElement {
	private request?: AbortController;

	async connectedCallback() {
		const lists = new Map<string, HTMLUListElement>();
		for (const list of this.querySelectorAll<HTMLUListElement>(
			"ul[data-post-reaction-counts]",
		)) {
			list.replaceChildren();
			const id = list.dataset.postReactionCounts;
			if (id) lists.set(id, list);
		}
		if (!lists.size) return;

		// One read per page, including Swup revisits after reacting to a post.
		this.request = new AbortController();
		const { signal } = this.request;
		const items = await getReactions("posts", [...lists.keys()], signal).catch(
			() => [],
		);
		if (signal.aborted) return;
		const locale = this.lang === "en" ? "en" : "ja";
		const text = reactionText[locale];
		for (const { id, counts } of items) {
			const list = lists.get(id);
			if (!list) continue;
			for (const code of codes) {
				const count = counts[code];
				if (!count) continue;
				const item = document.createElement("li");
				item.className = "whitespace-nowrap";
				const visible = document.createElement("span");
				visible.setAttribute("aria-hidden", "true");
				visible.textContent = `${REACTIONS[code]} ${count.toLocaleString(locale)}`;
				const label = document.createElement("span");
				label.className = "sr-only";
				label.textContent = text.reactionCount(text.emoji[code], count);
				item.append(visible, label);
				list.append(item);
			}
		}
	}

	disconnectedCallback() {
		this.request?.abort();
	}
}

if (
	import.meta.env.PUBLIC_BITS_REACTIONS === "true" &&
	!customElements.get("post-card-list")
) {
	customElements.define("post-card-list", PostCardList);
}
