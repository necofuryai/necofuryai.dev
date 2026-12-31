import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCopyrightYear } from "../../src/utils/date-utils.ts";

test("the copyright year changes at midnight in Japan", () => {
	assert.equal(formatCopyrightYear(new Date("2026-12-31T14:59:59Z")), "2026");
	assert.equal(formatCopyrightYear(new Date("2026-12-31T15:00:00Z")), "2027");
	assert.equal(formatCopyrightYear(new Date("2027-12-31T15:00:00Z")), "2028");
});
