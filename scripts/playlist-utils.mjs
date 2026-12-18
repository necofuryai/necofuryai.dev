/**
 * fetch-playlists.mjs の純粋ロジック部分。node --test (tests/unit/) から
 * 直接 import するため、ネットワークやファイル I/O を持たない。
 */

/**
 * --weekly 指定時は weekly: true のプレイリストだけを対象にする。
 * JSON の order フィールドは全体リスト内の位置で決まるため、
 * 絞り込み後も元の index を order として保持する。
 */
export function selectPlaylists(playlists, { weeklyOnly = false } = {}) {
	return playlists
		.map((playlist, order) => ({ playlist, order }))
		.filter(({ playlist }) => !weeklyOnly || playlist.weekly === true);
}

// 日本語版と同じ曲を問い合わせる。曲とミュージックビデオの両方で使える上限は 100 件。
export function englishTrackRequests(storefront, items) {
	const requests = [];
	for (const type of ["songs", "music-videos"]) {
		const ids = [
			...new Set(
				items.filter((item) => item.type === type).map((item) => item.id),
			),
		];
		for (let i = 0; i < ids.length; i += 100) {
			const query = new URLSearchParams({
				ids: ids.slice(i, i + 100).join(","),
				l: "en-US",
			});
			requests.push(`/v1/catalog/${storefront}/${type}?${query}`);
		}
	}
	return requests;
}

// 英語版のレスポンスにない曲や項目は日本語版の表記を使う。
export function toTracks(items, englishItems) {
	const byId = new Map(englishItems.map((item) => [item.id, item.attributes]));
	return items.map(({ id, attributes }) => {
		const english = byId.get(id);
		const en = {};
		if (english?.name && english.name !== attributes.name) {
			en.title = english.name;
		}
		if (english?.artistName && english.artistName !== attributes.artistName) {
			en.artist = english.artistName;
		}
		if (english?.albumName && english.albumName !== attributes.albumName) {
			en.album = english.albumName;
		}
		return {
			id,
			title: attributes.name,
			artist: attributes.artistName,
			album: attributes.albumName ?? null,
			...(Object.keys(en).length ? { en } : {}),
			durationMs: attributes.durationInMillis ?? null,
			url: attributes.url ?? null,
			previewUrl: attributes.previews?.[0]?.url ?? null,
			artworkUrlTemplate: attributes.artwork?.url ?? null,
		};
	});
}

/**
 * fetchedAt だけが違う再取得結果を「変更なし」と判定する
 * (トラックが無変更の週に diff だけ生まれて PR が作られるのを防ぐ)。
 * キー順序が一致する前提の JSON 比較なので、スクリプトの出力構造を
 * 変えた直後は「変更あり」に倒れ、単に再書き込みされるだけで安全。
 */
export function isSamePlaylistContent(a, b) {
	if (!a || !b) {
		return false;
	}
	return (
		JSON.stringify({ ...a, fetchedAt: null }) ===
		JSON.stringify({ ...b, fetchedAt: null })
	);
}
