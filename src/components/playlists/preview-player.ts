import { formatDuration } from "@utils/playlist-utils";

export function initPreview() {
	// Swup の再訪でもイベント委譲と audio は 1 組だけ。ボタンとプレイヤーはページごとに取り直す。
	if (document.documentElement.hasAttribute("data-am-preview-ready")) return;
	document.documentElement.setAttribute("data-am-preview-ready", "");

	const audio = document.createElement("audio");
	audio.preload = "none";
	audio.setAttribute("data-am-preview-audio", "");
	let current: { button: HTMLButtonElement; player: HTMLElement } | null = null;
	let lastVolume = audio.volume;

	// The audio element persists, but Swup replaces the controls on each visit.
	function updateVolume() {
		if (!current) return;
		const mute = current.player.querySelector("[data-am-mute]");
		const slider =
			current.player.querySelector<HTMLInputElement>("[data-am-volume]");
		if (!mute || !slider) return;
		const muted = audio.muted || audio.volume === 0;
		mute.setAttribute("aria-pressed", String(muted));
		slider.value = String(Math.round(audio.volume * 100));
		slider.setAttribute("aria-valuetext", `${slider.value}%`);
	}

	function stop() {
		if (!current) return;
		const { button, player } = current;
		current = null;
		audio.pause();
		audio.removeAttribute("src");
		audio.load();
		button.removeAttribute("aria-busy");
		button.removeAttribute("data-am-playing");
		button.setAttribute("aria-pressed", "false");
		if (player.querySelector(":focus-visible")) {
			const collapsed = button.closest("details:not([open])");
			(collapsed?.querySelector("summary") ?? button).focus();
		}
		player.hidden = true;
	}

	function updateTime() {
		if (!current || current.player.hidden) return;
		const { player } = current;
		const progress = player.querySelector("progress");
		const time = player.querySelector("[data-am-time]");
		if (!progress || !time) return;
		const duration =
			Number.isFinite(audio.duration) && audio.duration > 0
				? audio.duration
				: 30;
		progress.max = duration;
		progress.value = audio.currentTime;
		const elapsed = formatDuration(Math.floor(audio.currentTime) * 1000);
		time.textContent = `${elapsed} / ${formatDuration(duration * 1000)}`;
	}

	async function play(button: HTMLButtonElement) {
		const player = document.getElementById("am-player");
		const row = button.closest("li");
		const url = button.dataset.amPreviewUrl;
		const cover = player?.querySelector<HTMLImageElement>(".am-disc img");
		const glow = player?.querySelector<HTMLImageElement>(".am-glow img");
		if (!player || !row || !url || !cover || !glow) return;
		if (!audio.isConnected) document.body.append(audio);
		if (player.parentElement !== document.body) document.body.append(player);

		// A → B → A と連打した場合も、先に開始した play() の完了で今の曲を上書きしない。
		const request = { button, player };
		current = request;
		button.setAttribute("aria-busy", "true");
		audio.src = url;
		try {
			await audio.play();
		} catch {
			if (current === request) stop();
			return;
		}
		if (current !== request || audio.paused) return;

		button.removeAttribute("aria-busy");
		button.setAttribute("data-am-playing", "");
		button.setAttribute("aria-pressed", "true");
		for (const selector of ["[data-am-title]", "[data-am-artist]"]) {
			const field = player.querySelector(selector);
			if (field)
				field.textContent = row.querySelector(selector)?.textContent ?? "";
		}
		// Reuse the thumbnail, including the selected srcset candidate. The note
		// underneath remains visible if this track has no artwork or it fails.
		const artwork = row.querySelector("img");
		cover.hidden = true;
		glow.hidden = true;
		cover.onload = () => {
			if (current !== request) return;
			glow.src = cover.src;
			cover.hidden = false;
			glow.hidden = false;
		};
		if (artwork) cover.src = artwork.currentSrc || artwork.src;
		else cover.removeAttribute("src");
		updateVolume();
		const color = getComputedStyle(row).getPropertyValue("--am-bg");
		player.style.setProperty("--am-bg", color || "var(--primary)");
		player.hidden = false;
		updateTime();
		if (button.matches(":focus-visible"))
			button.scrollIntoView({ block: "nearest" });
	}

	audio.addEventListener("timeupdate", updateTime);
	audio.addEventListener("volumechange", updateVolume);
	audio.addEventListener("durationchange", updateTime);
	audio.addEventListener("ended", stop);
	audio.addEventListener("error", stop);
	audio.addEventListener("pause", () => {
		// 切替前の pause イベントが新しい曲の再生開始後に届くことがある。
		if (audio.paused) stop();
	});

	document.addEventListener("input", ({ target }) => {
		if (
			!(target instanceof HTMLInputElement) ||
			!target.matches("[data-am-volume]")
		)
			return;
		if (audio.volume > 0) lastVolume = audio.volume;
		audio.volume = target.valueAsNumber / 100;
		audio.muted = false;
	});

	document.addEventListener("click", (event) => {
		const target = event.target;
		if (!(target instanceof Element)) return;
		if (target.closest("[data-am-mute]")) {
			if (audio.volume === 0) {
				audio.volume = lastVolume;
				audio.muted = false;
			} else {
				audio.muted = !audio.muted;
			}
			return;
		}
		if (target.closest("[data-am-stop]")) {
			stop();
			return;
		}
		const button = target.closest<HTMLButtonElement>("[data-am-preview-url]");
		if (button) {
			const toggleOff = current?.button === button;
			stop();
			if (!toggleOff) void play(button);
			return;
		}
		const details = target
			.closest("[data-am-collapse-tracks]")
			?.closest("details");
		if (details) {
			details.open = false;
			details.querySelector("summary")?.focus();
		}
	});

	// 一覧を閉じても、残りの全曲を Tab で移動せずに試聴を止められる。
	document.addEventListener("keydown", (event) => {
		if (
			!current ||
			event.key !== "Escape" ||
			event.defaultPrevented ||
			event.isComposing
		)
			return;
		const target = event.target;
		if (target instanceof Element && target.closest("main, #am-player")) stop();
	});

	document.addEventListener("swup:content:replace", () => {
		stop();
		document.querySelector("body > #am-player")?.remove();
	});
}
