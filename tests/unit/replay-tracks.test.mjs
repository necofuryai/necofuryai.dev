import assert from "node:assert/strict";
import { test } from "node:test";
import { getThreeYearReplay } from "../../src/utils/playlist-utils.ts";

function replay(year, ids, placeholder = false) {
	return {
		slug: `replay-${year}`,
		playlist: {
			placeholder,
			tracks: ids.map((id) => ({ id, title: "Song", album: `Replay ${year}` })),
		},
	};
}

test("uses the latest Replay's order and metadata with ranks from oldest to newest", () => {
	const latest = replay(2026, ["c", "b", "a"]);
	assert.deepEqual(
		getThreeYearReplay([
			replay("all-time", ["c"]),
			latest,
			replay(2024, ["a", "b"]),
			replay(2025, ["b", "c", "a"]),
		]),
		{
			years: [2024, 2025, 2026],
			tracks: [
				{ track: latest.playlist.tracks[1], ranks: [2, 1, 2] },
				{ track: latest.playlist.tracks[2], ranks: [1, 3, 3] },
			],
		},
	);
});

test("rolls forward using only the newest three annual Replay slugs", () => {
	const latest = replay(2027, ["new"]);
	assert.deepEqual(
		getThreeYearReplay([
			replay(2025, ["old", "new"]),
			replay(2024, ["old"]),
			latest,
			replay(2026, ["new", "old"]),
			replay("2028-extra", ["old"]),
		]),
		{
			years: [2025, 2026, 2027],
			tracks: [{ track: latest.playlist.tracks[0], ranks: [2, 1, 1] }],
		},
	);
});

test("counts each ID once at its first position without renumbering later tracks", () => {
	const latest = replay(2026, ["a", "a", "b"]);
	assert.deepEqual(
		getThreeYearReplay([
			replay(2024, ["a", "a", "b"]),
			replay(2025, ["b", "a", "a"]),
			latest,
		])?.tracks,
		[
			{ track: latest.playlist.tracks[0], ranks: [1, 2, 1] },
			{ track: latest.playlist.tracks[2], ranks: [3, 1, 3] },
		],
	);
});

test("requires three distinct consecutive years of real data without fallback", () => {
	const older = [replay(2024, ["a"]), replay(2025, ["a"])];
	const full = [...older, replay(2026, ["a"])];
	assert.equal(getThreeYearReplay([]), null);
	assert.equal(getThreeYearReplay([...older, older[0]]), null);
	assert.equal(getThreeYearReplay([...full, replay(2028, ["a"])]), null);
	assert.equal(getThreeYearReplay([...full, replay(2027, ["a"], true)]), null);
	assert.equal(getThreeYearReplay([...full, replay(2027, [])]), null);
});

test("hides results when matching titles have no shared track ID", () => {
	assert.equal(
		getThreeYearReplay([
			replay(2024, ["a", "b"]),
			replay(2025, ["b", "c"]),
			replay(2026, ["c", "a"]),
		]),
		null,
	);
});
