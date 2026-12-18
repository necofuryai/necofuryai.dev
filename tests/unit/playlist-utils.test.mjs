import assert from "node:assert/strict";
import { test } from "node:test";
import {
	englishTrackRequests,
	isSamePlaylistContent,
	selectPlaylists,
	toTracks,
} from "../../scripts/playlist-utils.mjs";

test("selectPlaylists returns every playlist with its position by default", () => {
	const list = [{ slug: "a", weekly: true }, { slug: "b" }];
	assert.deepEqual(selectPlaylists(list), [
		{ playlist: list[0], order: 0 },
		{ playlist: list[1], order: 1 },
	]);
});

test("selectPlaylists keeps original order indexes when filtering weekly", () => {
	// weekly が先頭以外にあっても order (= JSON に書かれる表示順) がずれないこと
	const list = [
		{ slug: "a" },
		{ slug: "b", weekly: true },
		{ slug: "c" },
		{ slug: "d", weekly: true },
	];
	assert.deepEqual(selectPlaylists(list, { weeklyOnly: true }), [
		{ playlist: list[1], order: 1 },
		{ playlist: list[3], order: 3 },
	]);
});

test("requests English labels in the original storefront, grouped by type and ID", () => {
	const songs = Array.from({ length: 101 }, (_, i) => ({
		type: "songs",
		id: String(i + 1),
	}));
	const requests = englishTrackRequests("jp", [
		...songs,
		songs[0],
		{ type: "music-videos", id: "201" },
	]).map((path) => new URL(path, "https://api.music.apple.com"));
	assert.deepEqual(
		requests.map((url) => [
			url.pathname,
			url.searchParams.get("l"),
			url.searchParams.get("ids"),
		]),
		[
			[
				"/v1/catalog/jp/songs",
				"en-US",
				songs
					.slice(0, 100)
					.map((s) => s.id)
					.join(","),
			],
			["/v1/catalog/jp/songs", "en-US", "101"],
			["/v1/catalog/jp/music-videos", "en-US", "201"],
		],
	);
	assert.deepEqual(englishTrackRequests("jp", []), []);
});

test("matches localized text by ID and keeps the original order, repeats and media", () => {
	const first = {
		id: "1",
		attributes: {
			name: "曲",
			artistName: "歌手",
			albumName: "アルバム",
			url: "https://music.apple.com/jp/album/example/10?i=1",
			previews: [{ url: "https://audio-ssl.itunes.apple.com/clip.m4a" }],
		},
	};
	const second = { id: "2", attributes: { name: "Song", artistName: "A" } };
	const missing = { id: "3", attributes: { name: "原題", artistName: "B" } };
	const tracks = toTracks(
		[first, second, missing, first],
		[second, { id: "1", attributes: { name: "Track", artistName: "Artist" } }],
	);
	assert.deepEqual(
		tracks.map((track) => track.id),
		["1", "2", "3", "1"],
	);
	assert.deepEqual(tracks[0].en, { title: "Track", artist: "Artist" });
	assert.equal(tracks[0].url, first.attributes.url);
	assert.equal(tracks[0].previewUrl, first.attributes.previews[0].url);
	assert.equal(tracks[0].album, "アルバム");
	assert.equal(tracks[1].en, undefined);
	assert.equal(tracks[2].en, undefined);
	assert.equal(tracks[2].title, "原題");
	assert.deepEqual(tracks[3], tracks[0]);
});

test("isSamePlaylistContent ignores fetchedAt-only differences", () => {
	const existing = {
		placeholder: false,
		order: 0,
		fetchedAt: "2026-07-20T21:48:45.409Z",
		id: "pl.rp-x",
		tracks: [{ id: "1", title: "Song" }],
	};
	const refetched = { ...existing, fetchedAt: "2026-07-27T21:48:00.000Z" };
	assert.equal(isSamePlaylistContent(existing, refetched), true);
});

test("isSamePlaylistContent detects real content changes", () => {
	const existing = {
		fetchedAt: "2026-07-20T21:48:45.409Z",
		tracks: [{ id: "1", title: "Song" }],
	};
	const refetched = {
		fetchedAt: "2026-07-27T21:48:00.000Z",
		tracks: [{ id: "2", title: "New Song" }],
	};
	assert.equal(isSamePlaylistContent(existing, refetched), false);
});

test("isSamePlaylistContent treats missing existing data as changed", () => {
	assert.equal(isSamePlaylistContent(null, { fetchedAt: "x" }), false);
});
