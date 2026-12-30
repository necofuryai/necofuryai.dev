export const personalProjects = [
	{
		title: { ja: "iOS 向けタスク管理アプリ", en: "iOS Productivity App" },
		description: {
			ja: "タスクリストと集中タイマーを組み合わせた iOS アプリを開発しました。Flutter 製のクライアントと Go 製の API を保守し、Google Cloud のインフラを Terraform で管理しています。リリースの自動化やエラー監視も行っています。",
			en: "I built an iOS app that pairs a task list with a focus timer. I maintain the Flutter client and Go API, manage the infrastructure on Google Cloud with Terraform, and handle release automation and error monitoring.",
		},
		technologies: ["Flutter", "Go", "Cloud Run", "Terraform", "GitHub Actions"],
	},
	{
		title: "depatrol",
		url: "https://github.com/necofuryai/depatrol",
		description: {
			ja: "複数の GitHub リポジトリを横断して、Dependabot による依存パッケージの更新状況を調べる CLI です。更新対象から漏れたパッケージや、更新が滞っている理由を表示します。PR のマージ後に変更が反映されたかどうかも確認できます。",
			en: "A command-line tool that checks whether Dependabot is keeping dependencies up to date across GitHub repositories. It flags gaps in coverage, explains why updates stall, and checks whether merged fixes took effect.",
		},
		technologies: ["Go", "GitHub API", "Dependabot"],
	},
	{
		title: "Genko",
		url: "https://github.com/necofuryai/genko-zed",
		description: {
			ja: "日本語で小説を書くための Zed 拡張機能です。会話文やルビを色分けし、章の見出しを一覧表示します。本文だけの文字数も集計できます。",
			en: "A Zed extension for writing fiction in Japanese. It highlights dialogue and ruby annotations, shows an outline of chapter headings, and counts characters in the manuscript body.",
		},
		technologies: ["Rust", "Tree-sitter", "Zed"],
	},
];
