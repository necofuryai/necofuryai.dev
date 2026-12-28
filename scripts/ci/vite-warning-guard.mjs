import { preservesWarnings } from "./vite-log-level.mjs";
import { checkAstroWarnings } from "./warning-policy.mjs";

const warningMethods = ["warn", "warnOnce"];
const methodsOf = (logger) => ({
	warn: logger?.warn,
	warnOnce: logger?.warnOnce,
});

// Svelte spreads these own properties just before compilation. Do not run
// a getter (or copy unrelated properties) an extra time to inspect them.
function warningFilter(options) {
	if (!options) return;
	const field = Object.getOwnPropertyDescriptor(options, "warningFilter");
	if (!field?.enumerable) return;
	if (!("value" in field))
		throw new Error("Cannot verify Svelte warningFilter accessor.");
	return field;
}

// Only inspect active warning hooks. A function can close over arbitrary
// plugin state, so never call it just to find out whether it filters logs.
function validators() {
	const verified = new WeakMap();
	const wrapped = new WeakSet();
	const environmentLoggers = new WeakMap();

	function check(owner, kind, callback) {
		if (callback == null) return;
		if (warningMethods.includes(kind) && callback === console.warn) return;
		if (verified.get(callback)?.has(kind)) return;
		const source =
			typeof callback === "function" &&
			Function.prototype.toString.call(callback);
		if (!source || source.length > 65536 || !preservesWarnings(kind, source))
			throw new Error(
				`Cannot verify that ${owner} ${kind} keeps warnings visible. Forward every warning explicitly.`,
			);
		if (!verified.has(callback)) verified.set(callback, new Set());
		verified.get(callback).add(kind);
	}

	function logger(current, original) {
		for (const key of warningMethods) {
			if (original?.[key] && !current?.[key])
				throw new Error(`Vite logger must provide ${key}.`);
			if (current?.[key] !== original?.[key])
				check("Vite logger", key, current?.[key]);
		}
	}

	function svelte(options) {
		check("Svelte", "onwarn", options.onwarn);
		check(
			"Svelte",
			"warningFilter",
			warningFilter(options.compilerOptions)?.value,
		);
		const dynamic = options.dynamicCompileOptions;
		if (!dynamic || wrapped.has(dynamic)) return;
		// The plugin merges the returned options into compileOptions. Inspect
		// the result of its normal invocation, including in-place mutations.
		options.dynamicCompileOptions = async function (input) {
			const { compileOptions } = input;
			const result = await dynamic.call(this, input);
			const field = warningFilter(result) ?? warningFilter(compileOptions);
			check("Svelte", "warningFilter", field?.value);
			return result;
		};
		wrapped.add(options.dynamicCompileOptions);
	}

	function bundler(options, viteOnLog) {
		if (!options) return;
		if (options.onLog !== viteOnLog) check("Rolldown", "onLog", options.onLog);
		check("Rolldown", "onwarn", options.onwarn);
		// Astro sets pluginTimings to false in every build.
		if (
			options.logLevel === "silent" ||
			Object.entries(options.checks ?? {}).some(
				([name, value]) => name !== "pluginTimings" && value === false,
			)
		)
			throw new Error("Keep Rolldown warnings and checks enabled.");
	}
	function environment(env, original) {
		const config = env.config;
		checkAstroWarnings({ config: { vite: config } });
		// Vite wraps the top-level logger for each environment.
		logger(env.getTopLevelConfig().logger, original);
		if (environmentLoggers.has(env))
			logger(env.logger, environmentLoggers.get(env));
		bundler(config.build?.rolldownOptions ?? config.build?.rollupOptions);
		for (const plugin of env.plugins) {
			check("Rolldown", "plugin.onLog", plugin.onLog?.handler ?? plugin.onLog);
			if (plugin.name === "vite-plugin-svelte:config" && plugin.api?.options)
				svelte(plugin.api.options);
		}
	}
	function remember(env) {
		environmentLoggers.set(env, methodsOf(env.logger));
	}
	return { logger, environment, bundler, remember };
}

export function warningIntegration() {
	let checked = false;
	const guard = validators();
	return {
		name: "check-resolved-warnings",
		hooks: {
			"astro:config:done"({ config }) {
				checkAstroWarnings({ config });
				guard.logger(config.vite?.customLogger);
			},
			"astro:build:setup"({ vite, updateConfig }) {
				checked = false;
				const original = methodsOf(vite.customLogger);
				// Vite supplies its own onLog bridge. Rolldown's options hooks
				// may replace the entire input without changing env.config.
				const bridges = new WeakMap();
				updateConfig({
					plugins: [
						{
							name: "remember-vite-logger",
							apply: "build",
							enforce: "pre",
							buildApp: {
								order: "pre",
								handler(builder) {
									for (const env of Object.values(builder.environments))
										guard.remember(env);
								},
							},
							options: {
								order: "pre",
								handler(input) {
									bridges.set(this.environment, input.onLog);
								},
							},
						},
						{
							name: "check-build-warnings",
							apply: "build",
							enforce: "post",
							// configResolved hooks run concurrently. Normal-order buildApp
							// runs after they settle and before Astro starts bundling.
							async buildApp(builder) {
								for (const env of Object.values(builder.environments))
									guard.environment(env, original);
								checked = true;
							},
							options: {
								order: "post",
								handler(input) {
									guard.bundler(input, bridges.get(this.environment));
								},
							},
							buildStart() {
								guard.environment(this.environment, original);
							},
						},
					],
				});
			},
			"astro:build:done"() {
				if (!checked) throw new Error("Vite warning checks did not run.");
			},
		},
	};
}
