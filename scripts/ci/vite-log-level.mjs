import { basename } from "node:path";
import { configFlow } from "./vite-config-flow.mjs";
import { createWarningProgram } from "./warning-program.mjs";

const suppressed =
	'Keep Vite warnings visible. Remove logLevel or use "info" or "warn".';
const unverifiable =
	'Cannot verify Vite logLevel. Set it to "info" or "warn" after dynamic options.';

function each(flow, object, name, visit) {
	if (!flow.isObject(object)) return;
	for (const field of flow.fields(object, name))
		if (field && !field.dynamic)
			for (const value of field.values) visit(value, field.source);
}

function visible(flow, kind, fn) {
	if (fn === null) return true;
	if (!fn?.node?.body && typeof fn !== "function") return false;
	if (kind !== "dynamicCompileOptions") return flow.forwards(fn, kind);
	let valid = true;
	flow.configure(fn, kind, undefined, (options) => {
		each(flow, options, "warningFilter", (filter) => {
			if (!visible(flow, "warningFilter", filter)) valid = false;
		});
	});
	return valid;
}

// Runtime callbacks can stringify as either expressions or object methods.
// Parse both as source only. Never invoke user code or resolve its imports.
export function preservesWarnings(kind, source) {
	try {
		for (const member of [`handler: (${source})`, source]) {
			const program = createWarningProgram(
				"callback.ts",
				`export default { ${member} };`,
			);
			if (program.file.parseDiagnostics.length) continue;
			const flow = configFlow(program);
			let result = false;
			flow.inspect(([object]) => {
				for (const key of flow.keys(object))
					each(flow, object, key, (fn) => {
						result = visible(flow, kind, fn);
					});
			});
			return result;
		}
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
	}
	return false;
}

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
	const field = (object, name, visit) => each(flow, object, name, visit);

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

	function handler(config, name, kind = name) {
		field(config, name, (fn, source) => {
			if (name === "onLog" && kind === "plugin.onLog" && flow.isObject(fn))
				return handler(fn, "handler", kind);
			if (visible(flow, kind, fn)) return;
			const setting =
				kind === "warn" || kind === "warnOnce"
					? `customLogger.${kind}`
					: kind === "dynamicCompileOptions"
						? "dynamicCompileOptions.warningFilter"
						: kind;
			issue(
				source,
				`Keep warnings visible. ${setting} must pass every warning through.`,
			);
		});
	}

	function svelte(options) {
		handler(options, "onwarn");
		handler(options, "dynamicCompileOptions");
		field(options, "compilerOptions", (compiler) =>
			handler(compiler, "warningFilter"),
		);
	}

	function selected(value, visit) {
		if (visited.has(value)) return;
		visited.add(value);
		if (Array.isArray(value)) {
			for (const item of value) selected(item, visit);
		} else if (value?.svelte) {
			for (const options of value.svelte) svelte(options);
		} else if (flow.isObject(value)) visit(value);
	}

	function plugin(value, config) {
		handler(value, "onLog", "plugin.onLog");
		for (const kind of [
			"config",
			"configEnvironment",
			"configResolved",
			"options",
		]) {
			function inspect(fn) {
				if (!fn?.node?.body) return;
				if (kind === "options") {
					flow.configure(fn, kind, undefined, bundler);
					return;
				}
				const original = kind === "configEnvironment" ? undefined : config;
				flow.configure(fn, kind, original, (options) => {
					checkVite(options, fn.node);
					if (kind === "configResolved") field(options, "logger", checkLogger);
				});
			}
			field(value, kind, (hook) => {
				if (flow.isObject(hook)) field(hook, "handler", inspect);
				else inspect(hook);
			});
		}
	}

	function bundler(options) {
		handler(options, "onLog");
		handler(options, "onwarn");
		field(options, "logLevel", (level, source) => {
			if (level === "silent")
				issue(
					source,
					"Keep warnings visible. Remove the bundler's silent logLevel.",
				);
		});
		field(options, "checks", (checks) => {
			for (const key of flow.keys(checks)) {
				// Astro sets this deprecated timing option to false itself.
				if (key === "pluginTimings") continue;
				field(checks, key, (value, source) => {
					if (value === false)
						issue(
							source,
							"Keep warnings visible. Do not disable Rolldown checks.",
						);
				});
			}
		});
		field(options, "plugins", (plugins) =>
			selected(plugins, (item) => handler(item, "onLog", "plugin.onLog")),
		);
	}

	function checkLogger(logger) {
		for (const key of ["warn", "warnOnce"]) handler(logger, key);
	}

	function checkOptions(config, source) {
		checkLevel(config, source);
		field(config, "customLogger", checkLogger);
		field(config, "build", (build) => {
			for (const name of ["rolldownOptions", "rollupOptions"])
				field(build, name, bundler);
		});
	}

	function checkVite(config, source) {
		checkOptions(config, source);
		field(config, "environments", (envs) => {
			for (const key of flow.keys(envs)) field(envs, key, checkOptions);
		});
		field(config, "plugins", (plugins) =>
			selected(plugins, (item) => plugin(item, config)),
		);
	}

	function suppressedLogger(logger, depth = 0) {
		if (depth > 12) throw new RangeError("Too many composed loggers.");
		let suppressedAt;
		field(logger, "entrypoint", (entrypoint) => {
			field(logger, "config", (options) => {
				if (entrypoint === "astro/logger/compose")
					field(options, "loggers", (loggers, source) => {
						if (
							Array.isArray(loggers) &&
							loggers.every((item) => suppressedLogger(item, depth + 1))
						)
							suppressedAt = source;
					});
				if (
					![
						"astro/logger/json",
						"astro/logger/node",
						"astro/logger/console",
					].includes(entrypoint)
				)
					return;
				field(options, "level", (level, source) => {
					if (level === "error" || level === "silent") suppressedAt = source;
				});
			});
		});
		return suppressedAt;
	}

	function checkAstro(config, source) {
		if (!flow.isObject(config)) return issue(source);
		for (const option of flow.fields(config, "vite"))
			if (option)
				for (const value of option.values) checkVite(value, option.source);
		field(config, "logger", (logger) => {
			const node = suppressedLogger(logger);
			if (node)
				issue(
					node,
					"Keep Astro warnings visible. Use logger.config.level debug, info or warn on at least one output.",
				);
		});
	}

	// Limit hook analysis to integrations selected by the exported config.
	// Plugin options and other hooks can have unrelated logLevel fields.
	function integration(value, config) {
		field(value, "hooks", (hooks) => {
			for (const [name, check] of [
				["astro:config:setup", checkAstro],
				["astro:build:setup", checkVite],
			]) {
				field(hooks, name, (fn, source) => {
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
			visited.clear();
			if (astro) {
				checkAstro(config, sourceNode);
				field(config, "integrations", (items) =>
					selected(items, (item) => integration(item, config)),
				);
			} else checkVite(config, sourceNode);
		}
	});
	for (const [node, message] of issues) {
		const file = node.getSourceFile();
		const { line } = file.getLineAndCharacterOfPosition(node.getStart());
		report(line + 1, message, file.fileName);
	}
}
