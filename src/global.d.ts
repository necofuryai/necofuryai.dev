import type { Swup } from "@swup/astro/client";

declare global {
	interface Window {
		gtag?: (
			command: "event",
			name: string,
			parameters: Record<string, string | number>,
		) => void;
		swup?: Swup;
		loadPagefind?: () => Promise<void>;
		pagefind?: {
			search: (
				query: string | null,
				options: { filters: { language: string } },
			) => Promise<{
				results: Array<{
					data: () => Promise<SearchResult>;
				}>;
			}>;
		} | null;
	}
}

interface SearchResult {
	url: string;
	meta: {
		title: string;
	};
	excerpt: string;
	content?: string;
	word_count?: number;
	filters?: Record<string, unknown>;
	anchors?: Array<{
		element: string;
		id: string;
		text: string;
		location: number;
	}>;
	weighted_locations?: Array<{
		weight: number;
		balanced_score: number;
		location: number;
	}>;
	locations?: number[];
	raw_content?: string;
	raw_url?: string;
	sub_results?: SearchResult[];
}
