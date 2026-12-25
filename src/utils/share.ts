export function nativeShareData(title: string, url: string) {
	if (typeof navigator.share !== "function") return;
	// Some apps drop the title if the URL is passed separately.
	const data = { title, text: `${title}\n${url}` };
	if (navigator.canShare?.(data) !== false) return data;
}

// Compose links locally. The browser only contacts the chosen service when
// the reader follows a link, and never sends the listing's query string.
export function shareLinks(title: string, url: string) {
	return {
		x: `https://x.com/intent/tweet?${new URLSearchParams({ text: title, url })}`,
		hatena: `https://b.hatena.ne.jp/entry/panel/?${new URLSearchParams({ url, btitle: title })}`,
	};
}
