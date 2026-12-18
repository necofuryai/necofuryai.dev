import type { PlaylistData, PlaylistTrack } from "../types/playlist";

// Global Links はホストだけを変える。特にアルバム内の曲を指す ?i= を残す。
function globalAppleMusicLink(url: string): string {
	return url.replace(
		/^https:\/\/music\.apple\.com\//,
		"https://geo.music.apple.com/",
	);
}

export function englishPlaylist(playlist: PlaylistData): PlaylistData {
	return {
		...playlist,
		url: globalAppleMusicLink(playlist.url),
		tracks: playlist.tracks.map((track) => ({
			...track,
			title: track.en?.title ?? track.title,
			artist: track.en?.artist ?? track.artist,
			album: track.en?.album ?? track.album,
			url: track.url && globalAppleMusicLink(track.url),
		})),
	};
}

// Apple Music API の Artwork.url は "https://.../{w}x{h}bb.jpg" 形式のテンプレート。
// {f} プレースホルダーを含む形式 (serialized-server-data 由来) にも備えて両方を置換する。
export function artworkUrl(template: string, size: number): string {
	return template
		.replace("{w}", String(size))
		.replace("{h}", String(size))
		.replace("{f}", "webp");
}

export function formatDuration(durationMs: number | null): string {
	if (durationMs === null) {
		return "-:--";
	}
	const totalSeconds = Math.round(durationMs / 1000);
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = String(totalSeconds % 60).padStart(2, "0");
	return `${minutes}:${seconds}`;
}

function rankTracks(tracks: PlaylistTrack[]) {
	const ranked = new Map<string, { track: PlaylistTrack; rank: number }>();
	for (const [index, track] of tracks.entries()) {
		if (track.id && !ranked.has(track.id)) {
			ranked.set(track.id, { track, rank: index + 1 });
		}
	}
	return ranked;
}

export function getThreeYearReplay(
	playlists: { slug: string; playlist: PlaylistData }[],
) {
	const byYear = new Map<number, PlaylistData>();
	for (const { slug, playlist } of playlists) {
		const match = /^replay-(\d{4})$/.exec(slug);
		if (match) {
			byYear.set(Number(match[1]), playlist);
		}
	}

	// 欠けた年や仮データの年を古い年で穴埋めしない。
	const years = [...byYear.keys()].sort((a, b) => a - b).slice(-3);
	if (years.length !== 3 || years[2] - years[0] !== 2) {
		return null;
	}
	const rankings = [];
	for (const year of years) {
		const playlist = byYear.get(year);
		if (!playlist || playlist.placeholder || !playlist.tracks.length) {
			return null;
		}
		rankings.push(rankTracks(playlist.tracks));
	}

	const [oldest, previous, latest] = rankings;
	const tracks: { track: PlaylistTrack; ranks: number[] }[] = [];
	for (const [id, { track, rank }] of latest) {
		const first = oldest.get(id);
		const second = previous.get(id);
		if (first && second) {
			tracks.push({ track, ranks: [first.rank, second.rank, rank] });
		}
	}
	return tracks.length ? { years, tracks } : null;
}
