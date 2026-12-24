export function stripInvalidXmlChars(str: string): string;

export function renderFeedContent(
	markdown: string,
	options?: {
		promotion?: boolean;
		locale?: "ja" | "en";
		postUrl?: URL;
		threadMarkerLines?: number[];
	},
): string;
