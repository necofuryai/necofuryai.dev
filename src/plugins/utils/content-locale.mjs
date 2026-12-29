// Use the manuscript language even when an English page falls back to Japanese.
export function contentLocale(file) {
	const lang = file.data.astro.frontmatter.lang;
	const english = lang
		? /^en(?:$|[-_])/i.test(lang)
		: /[/\\](posts|spec|bits)[/\\]en[/\\]/.test(file.path);
	return english ? "en" : "ja";
}
