export type ContributionStatus =
	| { state: "submitted" | "merged" }
	| { state: "released"; prefix: string; version: string; url: string };

export interface OpenSourceContribution {
	project: string;
	title: string;
	url: string;
	status: ContributionStatus;
	summary: string;
	related?: { label: string; url: string }[];
}

export const openSourceContributions = [
	{
		project: "Zed extensions",
		title: "Genko for Zed",
		url: "https://github.com/zed-industries/extensions/pull/8385",
		status: { state: "submitted" },
		summary:
			"I submitted Genko, an extension for writing fiction in Japanese, to Zed’s extension registry. I tested file recognition, syntax highlighting, the heading outline, Japanese bracket completion, and character counts in Zed Preview.",
	},
	{
		project: "Cloudflare Skills",
		title: "Fixing OpenTelemetry documentation links",
		url: "https://github.com/cloudflare/skills/pull/220",
		status: { state: "merged" },
		summary:
			"I corrected ten links that directed AI agents to HTML pages instead of Markdown. I also added links to the Workers-specific setup guide and verified that all 748 distinct index.md URLs in the repository returned Markdown.",
	},
	{
		project: "Biome",
		title: "Fixing false positives in useAnchorContent",
		url: "https://github.com/biomejs/biome/pull/11876",
		status: { state: "submitted" },
		summary:
			"I reported a false positive in Biome’s useAnchorContent rule and proposed a fix for Astro, Vue, and Svelte. The proposed change recognizes components with explicit closing tags as link content while preserving accessibility checks for Astro’s Image component.",
		related: [
			{
				label: "Bug report #11872",
				url: "https://github.com/biomejs/biome/issues/11872",
			},
		],
	},
	{
		project: "mise",
		title: "Investigating file loss during cache pruning",
		url: "https://github.com/jdx/mise/discussions/13420",
		status: {
			state: "released",
			prefix: "Both issues were fixed in",
			version: "v2026.9.13",
			url: "https://github.com/jdx/mise/releases/tag/v2026.9.13",
		},
		summary:
			"I documented a case where files disappeared from an installed tool, helping the maintainer trace the cause to cache pruning that followed symlinks outside the cache. I also identified a second bug where manual pruning ignored the setting intended to disable it.",
		related: [
			{
				label: "Maintainer’s fix #13424",
				url: "https://github.com/jdx/mise/pull/13424",
			},
		],
	},
	{
		project: "Claude Code Action",
		title: "Preventing unnecessary Bun cache retries",
		url: "https://github.com/anthropics/claude-code-action/pull/1580",
		status: {
			state: "released",
			prefix: "Released in",
			version: "v1.0.188",
			url: "https://github.com/anthropics/claude-code-action/releases/tag/v1.0.188",
		},
		summary:
			"I picked up another contributor’s fix for repeated cache save failures, rebased it onto the main branch, and verified that it eliminated the retries. I also documented a related failure in workflows triggered by workflow_run.",
		related: [
			{
				label: "Original fix #1259",
				url: "https://github.com/anthropics/claude-code-action/pull/1259",
			},
			{
				label: "Issue #1252",
				url: "https://github.com/anthropics/claude-code-action/issues/1252",
			},
		],
	},
] satisfies OpenSourceContribution[];
