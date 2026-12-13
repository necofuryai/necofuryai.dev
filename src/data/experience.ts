export interface ExperienceItem {
	period: string;
	title: string;
	description: string;
}

export const experienceItems = [
	{
		period: "2026–Now",
		title: "Software Engineer, B2B Support Systems",
		description:
			"I work on a ticketing system that our business customers and internal teams use to track and manage inquiries. We use TypeScript and Hono on the backend and Next.js on the frontend.",
	},
	{
		period: "2025–2026",
		title: "Cloud Infrastructure & CI/CD Lead",
		description:
			"I led cloud infrastructure and CI/CD for an internal web application. I brought existing AWS resources under Terraform management and introduced keyless authentication, automated rollbacks, monitoring, and operational runbooks.",
	},
	{
		period: "2024–2025",
		title: "Embedded Data Systems",
		description:
			"I ported an estimation algorithm from Python to a resource-constrained embedded system, verified its accuracy, and designed the testing and data output workflows.",
	},
	{
		period: "2022–2024",
		title: "Data Platform R&D",
		description:
			"I helped deliver the first release of a platform for sharing data across organizations. I worked on requirements, frontend and backend development, and AWS infrastructure managed with Terraform.",
	},
	{
		period: "2021–2022",
		title: "Security Operations",
		description:
			"I operated a security monitoring platform, automated routine maintenance with Ansible, and improved the procedures for adding log sources and upgrading the platform.",
	},
	{
		period: "2018–2021",
		title: "Enterprise Systems & Automation",
		description:
			"I customized open source software for internal use and automated routine tasks. I later led development and operations for a secure file transfer service, redesigning approval and detection workflows to reduce manual reviews.",
	},
] satisfies ExperienceItem[];
