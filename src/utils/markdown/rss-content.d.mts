export function stripInvalidXmlChars(str: string): string;
export function feedImageSources(
	html: string,
	paths: string[],
): Map<string, string>;

export function renderFeedContent(
	markdown: string,
	options?: {
		promotion?: boolean;
		locale?: "ja" | "en";
		postUrl?: URL;
		threadMarkerLines?: number[];
		images?: ReadonlyMap<string, string>;
	},
): string;
