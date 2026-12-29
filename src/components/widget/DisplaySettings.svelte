<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import Icon, { type IconifyIcon } from "@iconify/svelte";
import { getDefaultHue, getHue, setHue } from "@utils/setting-utils";
import { activePanel } from "../navbar-panels";

// Icon data resolved at build time in Navbar.astro, so that @iconify/svelte
// renders it without fetching from the Iconify API
let { icons, locale, hasBanner }: {
	locale: Locale;
	icons: { reset: IconifyIcon };
	hasBanner: boolean;
} = $props();

let hue = $state(getHue());
const panelOpen = $derived($activePanel === "display-setting");
const defaultHue = getDefaultHue();
let slider = $state<HTMLInputElement | undefined>();
let showStars = $state(!document.documentElement.hasAttribute("data-hide-stars"));

function setStars(visible: boolean) {
	showStars = visible;
	document.documentElement.toggleAttribute("data-hide-stars", !visible);
	if (visible) localStorage.removeItem("hideBannerStars");
	else localStorage.setItem("hideBannerStars", "true");
}

// 既定の色ではリセットしても何も変わらないので、ボタンは invisible で Tab 順からも外す
// (transition-all で、消えるときも visibility をフェードの終わりまで保つ)。
// 押すと自分が隠れてフォーカスの行き先がなくなるため、キーボードで押したときはスライダーへ移す
function resetHue(event: MouseEvent) {
	hue = getDefaultHue();
	if (document.activeElement === event.currentTarget) {
		slider?.focus();
	}
}

// スライダーの値が変わるたびに CSS 変数へ反映する。
// 旧 `$: if (hue || hue === 0)` のガードは hue が数値である限り常に真なので落とした。
$effect(() => {
	setHue(hue);
});
</script>

<div id="display-setting" inert={!panelOpen} class={[
    "float-panel absolute w-80 max-w-[calc(100vw-2rem)] right-4 px-4 py-4",
    { "float-panel-closed": !panelOpen },
]}>
    <div class="flex flex-row gap-2 mb-3 items-center justify-between">
        <div class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3
            before:w-1 before:h-4 before:rounded-md before:bg-[var(--primary)]
            before:absolute before:-left-3 before:top-[0.33rem]"
        >
            {i18n(I18nKey.themeColor, locale)}
            <button type="button" aria-label={locale === "ja" ? "既定の色に戻す" : "Reset to Default"}
                    class={[
                        "btn-regular transition-all w-7 h-7 rounded-md active:scale-90 will-change-transform",
                        { "opacity-0 invisible": hue === defaultHue },
                    ]}
                    onclick={resetHue}>
                <div class="text-[var(--btn-content)]">
                    <Icon icon={icons.reset} class="text-[0.875rem]"></Icon>
                </div>
            </button>
        </div>
        <div class="flex gap-1">
            <div id="hueValue" class="transition bg-[var(--btn-regular-bg)] w-10 h-7 rounded-md flex justify-center
            font-bold text-sm items-center text-[var(--btn-content)]">
                {hue}
            </div>
        </div>
    </div>
    <div class="w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded-sm select-none">
        <input aria-label={i18n(I18nKey.themeColor, locale)} type="range" min="0" max="360" bind:value={hue}
               class="slider" id="colorSlider" step="5" style="width: 100%" bind:this={slider}>
    </div>
    {#if hasBanner}
        <label class="mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-[var(--line-divider)] pt-2 text-sm font-medium text-90">
            {locale === "ja" ? "バナーに星を表示" : "Show stars on the banner"}
            <input type="checkbox" class="size-5 cursor-pointer accent-[var(--primary-text)]"
                checked={showStars} onchange={(event) => setStars(event.currentTarget.checked)} />
        </label>
    {/if}
</div>


<style>
#display-setting input[type="range"] {
	-webkit-appearance: none;
	height: 1.5rem;
	background-image: var(--color-selection-bar);
	transition: background-image 0.15s ease-in-out;
}

/* Input Thumb */
#display-setting input[type="range"]::-webkit-slider-thumb {
	-webkit-appearance: none;
	height: 1rem;
	width: 0.5rem;
	border-radius: 0.125rem;
	background: rgba(255, 255, 255, 0.7);
	box-shadow: none;
}

#display-setting input[type="range"]::-webkit-slider-thumb:hover {
	background: rgba(255, 255, 255, 0.8);
}

#display-setting input[type="range"]::-webkit-slider-thumb:active {
	background: rgba(255, 255, 255, 0.6);
}

#display-setting input[type="range"]::-moz-range-thumb {
	-webkit-appearance: none;
	height: 1rem;
	width: 0.5rem;
	border-radius: 0.125rem;
	border-width: 0;
	background: rgba(255, 255, 255, 0.7);
	box-shadow: none;
}

#display-setting input[type="range"]::-moz-range-thumb:hover {
	background: rgba(255, 255, 255, 0.8);
}

#display-setting input[type="range"]::-moz-range-thumb:active {
	background: rgba(255, 255, 255, 0.6);
}

#display-setting input[type="range"]::-ms-thumb {
	-webkit-appearance: none;
	height: 1rem;
	width: 0.5rem;
	border-radius: 0.125rem;
	background: rgba(255, 255, 255, 0.7);
	box-shadow: none;
}

#display-setting input[type="range"]::-ms-thumb:hover {
	background: rgba(255, 255, 255, 0.8);
}

#display-setting input[type="range"]::-ms-thumb:active {
	background: rgba(255, 255, 255, 0.6);
}
</style>
