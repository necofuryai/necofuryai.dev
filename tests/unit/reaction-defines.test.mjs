import assert from "node:assert/strict";
import { test } from "node:test";
import { reactionDefines } from "../../scripts/reaction-defines.mjs";

const main = { WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" };
const enabled = {
	"import.meta.env.PUBLIC_BITS_REACTIONS": JSON.stringify("true"),
};
const disabled = {
	"import.meta.env.PUBLIC_BITS_REACTIONS": JSON.stringify("false"),
};

test("Workers Builds enables reactions on main unless explicitly disabled", () => {
	assert.deepEqual(reactionDefines(main), enabled);
	assert.deepEqual(
		reactionDefines({ ...main, PUBLIC_BITS_REACTIONS: "true" }),
		enabled,
	);
	assert.deepEqual(
		reactionDefines({ ...main, PUBLIC_BITS_REACTIONS: "" }),
		enabled,
	);
	assert.deepEqual(
		reactionDefines({ ...main, PUBLIC_BITS_REACTIONS: "false" }),
		disabled,
	);
});

test("Workers Builds disables reactions on previews even with a shared opt-in", () => {
	const preview = { ...main, WORKERS_CI_BRANCH: "preview" };
	assert.deepEqual(reactionDefines(preview), disabled);
	assert.deepEqual(
		reactionDefines({ ...preview, PUBLIC_BITS_REACTIONS: "true" }),
		disabled,
	);
	assert.deepEqual(reactionDefines({ WORKERS_CI: "1" }), disabled);
});

test("local builds and GitHub Actions leave the public flag to Astro", () => {
	assert.deepEqual(reactionDefines({}), {});
	assert.deepEqual(reactionDefines({ WORKERS_CI_BRANCH: "main" }), {});
	assert.deepEqual(
		reactionDefines({ CI: "true", PUBLIC_BITS_REACTIONS: "true" }),
		{},
	);
});
