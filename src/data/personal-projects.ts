export const personalProjects = [
	{
		title: "iOS Productivity App",
		description:
			"I built an iOS app that pairs a task list with a focus timer. I maintain the Flutter client and Go API, manage the infrastructure on Google Cloud with Terraform, and handle release automation and error monitoring.",
		technologies: ["Flutter", "Go", "Cloud Run", "Terraform", "GitHub Actions"],
	},
	{
		title: "depatrol",
		url: "https://github.com/necofuryai/depatrol",
		description:
			"A command-line tool that checks whether Dependabot is keeping dependencies up to date across GitHub repositories. It flags gaps in coverage, explains why updates stall, and checks whether merged fixes took effect.",
		technologies: ["Go", "GitHub API", "Dependabot"],
	},
	{
		title: "Genko",
		url: "https://github.com/necofuryai/genko-zed",
		description:
			"A Zed extension for writing fiction in Japanese. It highlights dialogue and ruby annotations, shows an outline of chapter headings, and counts characters in the manuscript body.",
		technologies: ["Rust", "Tree-sitter", "Zed"],
	},
];
