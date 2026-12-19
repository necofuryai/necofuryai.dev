import assert from "node:assert/strict";
import { test } from "node:test";
import {
	defaults,
	jobs,
	maxMinutes,
	minMinutes,
	schedule,
} from "../../src/utils/diagrams/pipeline-timeline.ts";

test("the default comparison keeps Test after Build and moves Lint to a second runner", () => {
	const sequential = schedule(defaults, "serial");
	const parallel = schedule(defaults, "parallel");
	assert.equal(sequential.total, 6);
	assert.equal(parallel.total, 5);
	assert.equal(parallel.saved, 1);
	assert.deepEqual(
		sequential.rows.map(({ start, end }) => [start, end]),
		[
			[0, 2],
			[2, 5],
			[5, 6],
		],
	);
	assert.deepEqual(
		parallel.rows.map(({ start, end }) => [start, end]),
		[
			[0, 2],
			[2, 5],
			[0, 1],
		],
	);
});

test("the last job to finish determines elapsed time, including ties and a long lint job", () => {
	for (const [Lint, total, saved, last] of [
		[1, 5, 1, "Test"],
		[5, 5, 5, "both"],
		[10, 10, 5, "Lint"],
	]) {
		const input = Object.freeze({ ...defaults, Lint });
		const result = schedule(input, "parallel");
		assert.equal(result.total, total);
		assert.equal(result.saved, saved);
		assert.equal(result.parallelFinish, last);
		assert.equal(result.serial, result.parallel + saved);
	}
});

test("each slider accepts only whole minutes in range", () => {
	for (const job of jobs) {
		for (const value of [minMinutes, maxMinutes]) {
			assert.doesNotThrow(() =>
				schedule({ ...defaults, [job]: value }, "serial"),
			);
		}
		for (const value of [
			0,
			-1,
			1.5,
			maxMinutes + 1,
			Number.NaN,
			Number.POSITIVE_INFINITY,
			undefined,
		]) {
			assert.throws(
				() => schedule({ ...defaults, [job]: value }, "parallel"),
				RangeError,
			);
		}
	}
});
