import { createNodeEngine, MermanOperationError } from "@mermanjs/node-wasm";

// Use the same plain-text labels for the figure and the RSS fallback.
// Mermaid also accepts a multiline accDescr delimited by braces.
export function mermaidLabels(source) {
	const title = source.match(/^[ \t]*accTitle[ \t]*:(.*)$/im)?.[1].trim();
	const description = source.match(
		/^[ \t]*accDescr[ \t]*(?::(.*)$|\{([^}]*)\})/im,
	);
	return {
		title,
		description: (description?.[1] ?? description?.[2])
			?.trim()
			.replace(/\s+/g, " "),
	};
}

// Astro can close Vite's config runner before rendering Markdown. Import
// the wrapper statically, then load WASM only for the first diagram.
let engine;

function renderSvg(renderer, source, appearance) {
	const svg = renderer.renderSvgSync(source, {
		timeoutMs: 5000,
		options: {
			resources: { profile: "constrained" },
			site_config: { htmlLabels: false },
			theme: { preset: "studio", appearance, precedence: "host" },
			svg: { pipeline: "resvg-safe", profile: "auto" },
		},
	});

	// Check the renderer's tags and styles, not literal text in node labels.
	// The SVG stays in an img, never in the page DOM or a public SVG file.
	for (const [markup] of svg.matchAll(
		/<style\b[^>]*>[\s\S]*?<\/style>|<[^>]+>/gi,
	)) {
		if (
			/<(?:a|image|script|foreignObject|iframe|object|embed)\b|\son\w+\s*=|\bhref\s*=\s*["'](?!#)|@import\b|url\((?!#)/i.test(
				markup,
			)
		)
			return { error: "外部参照や操作を含む図は使用できません。" };
	}

	const root = svg.match(/^<svg\b[^>]*>/)?.[0];
	const box = root
		?.match(/\bviewBox="([^"]+)"/)?.[1]
		.split(/\s+/)
		.map(Number);
	if (
		box?.length !== 4 ||
		!box.every(Number.isFinite) ||
		box[2] <= 0 ||
		box[3] <= 0
	)
		return { error: "図のサイズを取得できません。" };
	return { svg, width: Math.ceil(box[2]), height: Math.ceil(box[3]) };
}

function diagramImage(svg, width, height) {
	// PhotoSwipe uses the intrinsic image size for its zoom range. Give
	// the SVG room to scale without changing its width in the article.
	const sized = svg.replace(/^<svg\b[^>]*>/, (root) =>
		root
			.replace(/ (?:width|height)="[^"]*"/g, "")
			.replace(/max-width:[^;"]*;?/, "")
			.replace("<svg ", `<svg width="${width * 3}" height="${height * 3}" `),
	);
	return {
		width,
		height,
		src: `data:image/svg+xml;base64,${Buffer.from(sized).toString("base64")}`,
	};
}

export async function renderMermaid(source) {
	engine ??= createNodeEngine();
	const renderer = await engine;
	try {
		const light = renderSvg(renderer, source, "light");
		if (light.error) return light;
		const dark = renderSvg(renderer, source, "dark");
		if (dark.error) return dark;
		// Theme-specific shadows can change the viewBox. Reserve the same
		// space in both modes so switching themes keeps the text in place.
		const width = Math.max(light.width, dark.width);
		const height = Math.max(light.height, dark.height);
		return {
			light: diagramImage(light.svg, width, height),
			dark: diagramImage(dark.svg, width, height),
		};
	} catch (error) {
		if (!(error instanceof MermanOperationError)) throw error;
		return { error: error.message.split("\n", 1)[0] };
	}
}
