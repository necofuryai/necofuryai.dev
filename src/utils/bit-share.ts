// Compose links locally. The browser only contacts the chosen service when
// the reader follows a link, and never sends the listing's query string.
export function bitShareLinks(title: string, url: string) {
	return {
		x: `https://x.com/intent/tweet?${new URLSearchParams({ text: title, url })}`,
		bluesky: `https://bsky.app/intent/compose?${new URLSearchParams({ text: `${title}\n${url}` })}`,
		line: `https://social-plugins.line.me/lineit/share?${new URLSearchParams({ url, text: title })}`,
		hatena: `https://b.hatena.ne.jp/entry/panel/?${new URLSearchParams({ url, btitle: title })}`,
	};
}
