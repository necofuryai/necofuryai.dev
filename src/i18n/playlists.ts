function trackNoun(count: number) {
	return count === 1 ? "track" : "tracks";
}

export const playlistText = {
	ja: {
		description: "Apple Music でよく聴いた曲を年ごとに紹介します。",
		choosePlaylist: "プレイリストを選ぶ",
		intro:
			"私がよく聴いた曲を年ごとにまとめました。ジャケットを押すと30秒間試聴でき、曲名を押すと Apple Music が開きます。",
		favorites: "3年連続でランクインした曲",
		year: (year: number) => `${year}年`,
		rank: (rank: number) => `${rank}位`,
		credit:
			"トラックデータ、アートワーク、30 秒試聴音源は Apple Music API から取得しています。Apple および Apple Music は Apple Inc. の商標です。",
		artwork: (name: string) => `${name} のアートワーク`,
		trackCount: (count: number) => `${count} 曲`,
		duration: (minutes: number) => `約 ${minutes} 分`,
		listen: "Apple Music で聴く",
		placeholder: "これはプレースホルダーデータです。",
		replacePlaceholder: " を実行すると実データに置き換わります。",
		showMore: (count: number) => `残り ${count} 曲を表示`,
		collapse: "曲一覧を折りたたむ",
		preview: (title: string, artist: string) =>
			`${title}（${artist}）を30秒試聴`,
		player: "試聴プレイヤー",
		mute: "ミュート",
		volume: "試聴の音量",
		stop: "試聴を停止",
		stopHint: "試聴を停止（Esc）",
		progress: "試聴の再生位置",
	},
	en: {
		description: "My most-played tracks on Apple Music, year by year.",
		choosePlaylist: "Choose a playlist",
		intro:
			"Here are the tracks I played most each year. Select the cover art for a 30-second preview or the track title to open it in Apple Music.",
		favorites: "Tracks that made my Replay three years in a row",
		year: (year: number) => String(year),
		rank: (rank: number) => `#${rank}`,
		credit:
			"Track data, artwork, and 30-second previews come from the Apple Music API. Apple and Apple Music are trademarks of Apple Inc.",
		artwork: (name: string) => `Cover art for ${name}`,
		trackCount: (count: number) => `${count} ${trackNoun(count)}`,
		duration: (minutes: number) => `about ${minutes} min`,
		listen: "Listen on Apple Music",
		placeholder: "This playlist uses placeholder data. Run ",
		replacePlaceholder: " to load the actual playlist.",
		showMore: (count: number) => `Show ${count} more ${trackNoun(count)}`,
		collapse: "Collapse track list",
		preview: (title: string, artist: string) =>
			`Play a 30-second preview of ${title} by ${artist}`,
		player: "Preview player",
		mute: "Mute",
		volume: "Preview volume",
		stop: "Stop preview",
		stopHint: "Stop preview (Esc)",
		progress: "Preview progress",
	},
};
