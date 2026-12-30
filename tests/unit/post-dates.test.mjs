import assert from "node:assert/strict";
import { test } from "node:test";
import { postDates } from "../../src/utils/date-utils.ts";

const published = new Date("2026-07-18");

test("posts use the same calendar dates for the byline and structured data", () => {
	assert.deepEqual(postDates(published, new Date("2026-08-02")), {
		datePublished: "2026-07-18",
		dateModified: "2026-08-02",
	});
});

test("missing, earlier and same-day updates add no modification date", () => {
	for (const updated of [
		undefined,
		new Date("2026-07-17"),
		published,
		new Date("2026-07-18T23:59:59Z"),
	]) {
		assert.equal(postDates(published, updated).dateModified, undefined);
	}
});
