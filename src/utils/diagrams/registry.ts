import { diagramText } from "../../i18n/diagrams.ts";
import type { Locale } from "../../i18n/translation";

export type DiagramId = keyof typeof diagramText.ja;

export function isDiagramId(value: unknown): value is DiagramId {
	return typeof value === "string" && Object.hasOwn(diagramText.ja, value);
}

export function getDiagram(id: unknown, locale: Locale) {
	return isDiagramId(id) ? diagramText[locale][id] : undefined;
}

// The Markdown renderer, source checker and RSS parser accept the same
// single-line syntax. IDs select registered diagrams, never module paths.
export function parseDiagramDirective(line: string): DiagramId | undefined {
	const id = line
		.trim()
		.match(/^::diagram\{[ \t]*id=(["']?)([a-z0-9-]+)\1[ \t]*\}$/)?.[2];
	return isDiagramId(id) ? id : undefined;
}
