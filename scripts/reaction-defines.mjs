export function reactionDefines(env) {
	// Outside Workers Builds, let Astro load the normal PUBLIC_ variables.
	if (env.WORKERS_CI !== "1") return {};

	const enabled =
		env.WORKERS_CI_BRANCH === "main" && env.PUBLIC_BITS_REACTIONS !== "false";
	// Vite defines are JS expressions. Both HTML and client code expect a string.
	return {
		"import.meta.env.PUBLIC_BITS_REACTIONS": JSON.stringify(String(enabled)),
	};
}
