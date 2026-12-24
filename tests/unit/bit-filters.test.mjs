import assert from "node:assert/strict";
import { test } from "node:test";
import {
	bitSearch,
	bitTags,
	filterBits,
	parseBitFilters,
} from "../../src/utils/bit-filters.ts";

test("default Bits filters and invalid options produce a clean URL", () => {
	const defaults = {
		tags: [],
		match: "any",
		sort: "newest",
		tagSort: "name",
		page: 1,
	};
	for (const query of [
		"",
		"?match=any&sort=newest&tagSort=name&page=1",
		"?tag=&tag=+&match=or&sort=desc&tagSort=popular&other=ignored",
	]) {
		assert.deepEqual(parseBitFilters(query), defaults);
		assert.equal(bitSearch(parseBitFilters(query)), "");
	}
});

test("Bits URLs preserve distinct tags in selection order and all display options", () => {
	const filters = {
		tags: ["C++", "技術 & #1", "Unknown"],
		match: "all",
		sort: "oldest",
		tagSort: "count",
		page: 2,
	};
	const search =
		"?tag=C%2B%2B&tag=%E6%8A%80%E8%A1%93+%26+%231&tag=Unknown&match=all&sort=oldest&tagSort=count&page=2";
	assert.equal(bitSearch(filters), search);
	assert.deepEqual(parseBitFilters(search), filters);
	assert.deepEqual(parseBitFilters(`${search}&tag=+C%2B%2B+&tag=`), filters);
	assert.equal(bitSearch(parseBitFilters("?tag=+Go+&tag=Go")), "?tag=Go");
});

test("Bits page numbers must be positive safe decimal integers", () => {
	for (const page of [
		"",
		"0",
		"-1",
		"1.5",
		"2x",
		"1e3",
		"0x10",
		"9007199254740992",
	]) {
		assert.equal(parseBitFilters(`?page=${page}`).page, 1, page);
	}
});

test("reaction order survives tag, language and pagination links", () => {
	const query = "?tag=Go&tag=AWS&match=all&sort=popular&tagSort=count&page=2";
	const filters = parseBitFilters(query);
	assert.equal(filters.sort, "popular");
	assert.equal(bitSearch(filters), query);
	assert.equal(
		bitSearch({ ...filters, sort: "newest" }),
		query.replace("&sort=popular", ""),
	);
	assert.deepEqual(ids("?tag=Go&sort=popular"), ids("?tag=Go"));
});

const bits = Object.freeze([
	{ id: "go", tags: ["Go", "Go"], published: 1000 },
	{ id: "both", tags: ["Go", "AWS"], published: 3000 },
	{ id: "other", tags: ["Astro"], published: 3000 },
	{ id: "none", tags: [], published: 2000 },
]);

test("each tag is counted once per Bit and ties are sorted by name", () => {
	const astro = { name: "Astro", count: 1 };
	const aws = { name: "AWS", count: 1 };
	const go = { name: "Go", count: 2 };
	assert.deepEqual(bitTags(bits, "name"), [astro, aws, go]);
	assert.deepEqual(bitTags(bits, "count"), [go, astro, aws]);
	assert.deepEqual(bitTags([], "count"), []);
});

test("distinct tags with equivalent Unicode spellings have a consistent order", () => {
	const tags = ["が", "か\u3099"];
	assert.deepEqual(
		bitTags([{ tags }], "count"),
		bitTags([{ tags: [...tags].reverse() }], "count"),
	);
});

function ids(search) {
	return filterBits(bits, parseBitFilters(search)).map((bit) => bit.id);
}

test("Bits match any or all selected tags, including unknown tags", () => {
	assert.deepEqual(ids("?tag=Go&tag=AWS"), ["both", "go"]);
	assert.deepEqual(ids("?tag=Go&tag=AWS&match=all"), ["both"]);
	assert.deepEqual(ids("?tag=Go&tag=Unknown"), ["both", "go"]);
	assert.deepEqual(ids("?tag=Go&tag=Unknown&match=all"), []);
	assert.deepEqual(ids("?tag=Unknown"), []);
});

test("Bits retain input order on date ties and leave pagination to the caller", () => {
	assert.deepEqual(ids(""), ["both", "other", "none", "go"]);
	assert.deepEqual(ids("?sort=oldest&match=all&page=2"), [
		"go",
		"none",
		"both",
		"other",
	]);
	assert.deepEqual(ids("?tag=Go&sort=oldest"), ["go", "both"]);
});
