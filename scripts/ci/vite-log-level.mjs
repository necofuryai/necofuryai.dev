import { basename } from "node:path";
import { configFlow } from "./vite-config-flow.mjs";
import { createWarningProgram } from "./warning-program.mjs";

const suppressed =
	'Keep Vite warnings visible. Remove logLevel or use "info" or "warn".';
const unverifiable =
	'Cannot verify Vite logLevel. Set it to "info" or "warn" after dynamic options.';

export function checkViteLogLevel(filename, source, report, readSource) {
	try {
		const program = createWarningProgram(filename, source, readSource);
		checkConfig(
			configFlow(program),
			basename(filename).startsWith("astro."),
			report,
		);
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		report(
			1,
			"Cannot verify Vite logLevel within static analysis limits.",
			filename,
		);
	}
}

function checkConfig(flow, astro, report) {
	const issues = new Map();
	const visited = new Set();

	// Only deduplicate diagnostics. The same source can be safe on one path
	// and overridden or called with a different argument on the next.
	function issue(node, message = unverifiable) {
		if (issues.get(node) !== suppressed) issues.set(node, message);
	}

	function checkLevel(config, source) {
		if (!flow.isObject(config)) return issue(source);
		for (const field of flow.fields(config, "logLevel")) {
			if (!field) continue;
			const { values } = field;
			if (values.has("silent") || values.has("error"))
				issue(field.source, suppressed);
			else if ([...values].some((v) => v !== "info" && v !== "warn"))
				issue(field.source);
		}
	}

	function each(object, name, visit) {
		if (!flow.isObject(object)) return;
		for (const field of flow.fields(object, name))
			if (field) for (const value of field.values) visit(value, field.source);
	}

	function checkAstro(config, source) {
		if (!flow.isObject(config)) return issue(source);
		each(config, "vite", checkLevel);
	}

	// Limit hook analysis to integrations selected by the exported config.
	// Plugin options and other hooks can have unrelated logLevel fields.
	function integration(value, config) {
		if (Array.isArray(value)) {
			if (visited.has(value)) return;
			visited.add(value);
			for (const item of value) integration(item, config);
			return;
		}
		each(value, "hooks", (hooks) => {
			for (const [name, check] of [
				["astro:config:setup", checkAstro],
				["astro:build:setup", checkLevel],
			]) {
				each(hooks, name, (fn, source) => {
					if (!fn?.node?.body) return issue(source);
					flow.hook(
						fn,
						name === "astro:config:setup" ? config : undefined,
						(configs, site) => {
							for (const config of configs) check(config, site);
						},
					);
				});
			}
		});
	}

	flow.inspect((configs, sourceNode) => {
		for (const config of configs) {
			if (astro) {
				visited.clear();
				checkAstro(config, sourceNode);
				each(config, "integrations", (item) => integration(item, config));
			} else checkLevel(config, sourceNode);
		}
	});
	for (const [node, message] of issues) {
		const file = node.getSourceFile();
		const { line } = file.getLineAndCharacterOfPosition(node.getStart());
		report(line + 1, message, file.fileName);
	}
}
