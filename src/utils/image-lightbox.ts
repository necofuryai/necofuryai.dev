import PhotoSwipeLightbox from "photoswipe/lightbox";
import styles from "../styles/photoswipe.css?inline";

export function initImageLightbox(
	gallery: NodeListOf<HTMLImageElement>,
	requested?: HTMLImageElement,
) {
	// Swup replaces head styles on every visit. Restore these even if the
	// module itself is already cached when returning to an article.
	const style = document.createElement("style");
	style.textContent = styles;
	document.head.append(style);

	const lightbox = new PhotoSwipeLightbox({
		gallery,
		// PhotoSwipe 本体 (約 59 KB / サイト最大の JS) はライトボックスを開いたときに
		// 初めて読み込む。モジュールのトップレベルで import() を評価して Promise を
		// 渡すと、画像を 1 枚も持たないトップページなどでも全ページで取得されてしまう。
		pswpModule: () => import("photoswipe"),
		closeSVG:
			'<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M480-424 284-228q-11 11-28 11t-28-11q-11-11-11-28t11-28l196-196-196-196q-11-11-11-28t11-28q11-11 28-11t28 11l196 196 196-196q11-11 28-11t28 11q11 11 11 28t-11 28L536-480l196 196q11 11 11 28t-11 28q-11 11-28 11t-28-11L480-424Z"/></svg>',
		zoomSVG:
			'<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M340-540h-40q-17 0-28.5-11.5T260-580q0-17 11.5-28.5T300-620h40v-40q0-17 11.5-28.5T380-700q17 0 28.5 11.5T420-660v40h40q17 0 28.5 11.5T500-580q0 17-11.5 28.5T460-540h-40v40q0 17-11.5 28.5T380-460q-17 0-28.5-11.5T340-500v-40Zm40 220q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l224 224q11 11 11 28t-11 28q-11 11-28 11t-28-11L532-372q-30 24-69 38t-83 14Zm0-80q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>',
		padding: { top: 20, bottom: 20, left: 20, right: 20 },
		wheelToZoom: true,
		arrowPrev: false,
		arrowNext: false,
		imageClickAction: "close",
		tapAction: "close",
		doubleTapAction: "zoom",
	});

	lightbox.addFilter("domItemData", (itemData, element) => {
		if (element instanceof HTMLImageElement) {
			itemData.src = element.src;
			itemData.alt = element.alt;

			itemData.w = Number(element.naturalWidth || window.innerWidth);
			itemData.h = Number(element.naturalHeight || window.innerHeight);

			itemData.msrc = element.src;
		}

		return itemData;
	});

	lightbox.init();

	// PhotoSwipe handles pointer clicks on the images themselves. Give
	// keyboard users a native control only when the lightbox is available.
	for (const image of gallery) {
		if (!image.matches(".custom-md .article-figure > img")) continue;
		if (image.nextElementSibling?.matches(".figure-zoom")) continue;
		const button = document.createElement("button");
		const label =
			document.documentElement.lang === "en" ? "Enlarge image" : "画像を拡大";
		const description = image.alt || image.nextElementSibling?.textContent;
		button.type = "button";
		button.className = "figure-zoom btn-regular";
		button.textContent = label;
		if (description)
			button.setAttribute("aria-label", `${label} (${description})`);
		button.onclick = () => lightbox.loadAndOpen(0, { gallery: image });
		image.after(button);
	}

	// PhotoSwipe writes motion overrides into its options when opened.
	const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
	function updateMotion({ matches }: MediaQueryListEvent) {
		if (!matches) {
			delete lightbox.options.showHideAnimationType;
			delete lightbox.options.zoomAnimationDuration;
		} else if (lightbox.pswp) {
			lightbox.pswp.options.showHideAnimationType = "none";
			lightbox.pswp.options.zoomAnimationDuration = 0;
		}
	}
	motion.addEventListener("change", updateMotion);
	if (requested?.isConnected) lightbox.loadAndOpen(0, { gallery: requested });
	return () => {
		motion.removeEventListener("change", updateMotion);
		lightbox.destroy();
		style.remove();
	};
}
