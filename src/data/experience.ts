import type { Locale } from "@i18n/translation";

export interface ExperienceItem {
	startYear: number;
	endYear?: number;
	title: Record<Locale, string>;
	description: Record<Locale, string>;
}

export const experienceItems = [
	{
		startYear: 2026,
		title: {
			ja: "法人向けサポートシステムのソフトウェアエンジニア",
			en: "Software Engineer, B2B Support Systems",
		},
		description: {
			ja: "法人のお客様と社内の担当者が問い合わせの対応状況を共有・管理するチケットシステムを開発しています。バックエンドには TypeScript と Hono、フロントエンドには Next.js を使っています。",
			en: "I work on a ticketing system that our business customers and internal teams use to track and manage inquiries. We use TypeScript and Hono on the backend and Next.js on the frontend.",
		},
	},
	{
		startYear: 2025,
		endYear: 2026,
		title: {
			ja: "クラウドインフラ・CI/CD リーダー",
			en: "Cloud Infrastructure & CI/CD Lead",
		},
		description: {
			ja: "社内向け Web アプリケーションのクラウドインフラと CI/CD の整備を主導しました。既存の AWS リソースを Terraform の管理下に移し、キーレス認証、自動ロールバック、監視を導入しました。運用手順書も作成しました。",
			en: "I led cloud infrastructure and CI/CD for an internal web application. I brought existing AWS resources under Terraform management and introduced keyless authentication, automated rollbacks, monitoring, and operational runbooks.",
		},
	},
	{
		startYear: 2024,
		endYear: 2025,
		title: {
			ja: "組み込みシステムのデータ処理",
			en: "Embedded Data Systems",
		},
		description: {
			ja: "Python で実装された推定アルゴリズムを、リソースに制約のある組み込みシステムに移植し、推定精度を検証しました。テストとデータ出力の手順も設計しました。",
			en: "I ported an estimation algorithm from Python to a resource-constrained embedded system, verified its accuracy, and designed the testing and data output workflows.",
		},
	},
	{
		startYear: 2022,
		endYear: 2024,
		title: {
			ja: "データ基盤の研究開発",
			en: "Data Platform R&D",
		},
		description: {
			ja: "組織間でデータを共有する基盤の初回リリースに携わりました。要件定義、フロントエンドとバックエンドの開発、Terraform を使った AWS インフラの管理を担当しました。",
			en: "I helped deliver the first release of a platform for sharing data across organizations. I worked on requirements, frontend and backend development, and AWS infrastructure managed with Terraform.",
		},
	},
	{
		startYear: 2021,
		endYear: 2022,
		title: {
			ja: "セキュリティ運用",
			en: "Security Operations",
		},
		description: {
			ja: "セキュリティ監視基盤を運用し、定期的な保守作業を Ansible で自動化しました。ログの収集元を追加する手順や、監視基盤をアップグレードする手順も改善しました。",
			en: "I operated a security monitoring platform, automated routine maintenance with Ansible, and improved the procedures for adding log sources and upgrading the platform.",
		},
	},
	{
		startYear: 2018,
		endYear: 2021,
		title: {
			ja: "社内システムの開発と業務の自動化",
			en: "Enterprise Systems & Automation",
		},
		description: {
			ja: "オープンソースソフトウェアを社内向けにカスタマイズし、定型業務を自動化しました。その後は、安全にファイルを転送するサービスの開発・運用を主導しました。人手による確認を減らすため、承認と検知の仕組みを見直しました。",
			en: "I customized open source software for internal use and automated routine tasks. I later led development and operations for a secure file transfer service, redesigning approval and detection workflows to reduce manual reviews.",
		},
	},
] satisfies ExperienceItem[];
