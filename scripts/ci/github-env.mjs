import { environmentIssue } from "./warning-policy.mjs";

// GitHub's file commands use the first separator. A multiline value consumes
// everything through its exact delimiter, including assignment-like data.
export function githubEnvIssues(text) {
	return readGithubEnv(text).issues;
}

// For a stream, leave the incomplete final record to the next append.
export function readGithubEnv(text, partial = false) {
	const lines = text.split(/\r?\n/);
	const end = lines.length - (partial ? 1 : 0);
	const issues = [];
	for (let i = 0; i < end; i++) {
		const line = i + 1;
		const header = lines[i];
		const equals = header.indexOf("=");
		const marker = header.indexOf("<<");
		let message;
		if (equals > 0 && (marker < 0 || equals < marker)) {
			message = environmentIssue(
				header.slice(0, equals),
				header.slice(equals + 1),
			);
		} else if (marker > 0) {
			const delimiter = header.slice(marker + 2);
			if (!delimiter) continue;
			const first = ++i;
			while (i < end && lines[i] !== delimiter) i++;
			if (i === end) return { issues, consumed: line - 1 };
			message = environmentIssue(
				header.slice(0, marker),
				lines.slice(first, i).join("\n"),
			);
		}
		if (message) issues.push({ line, message });
	}
	return { issues, consumed: end };
}
