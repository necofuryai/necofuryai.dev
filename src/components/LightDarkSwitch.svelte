<script lang="ts">
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants.ts";
import I18nKey from "@i18n/i18nKey";
import { i18n, type Locale } from "@i18n/translation";
import Icon, { type IconifyIcon } from "@iconify/svelte";
import {
	applyThemeToDocument,
	getStoredTheme,
	setTheme,
} from "@utils/setting-utils.ts";
import { onMount } from "svelte";
import { MediaQuery } from "svelte/reactivity";
import type { LIGHT_DARK_MODE } from "@/types/config.ts";
import { activePanel, closePanel, DESKTOP_QUERY } from "./navbar-panels";

// Icon data resolved at build time in Navbar.astro, so that @iconify/svelte
// renders it without fetching from the Iconify API
let {
	icons,
	locale,
}: { locale: Locale; icons: { light: IconifyIcon; dark: IconifyIcon; auto: IconifyIcon } } =
	$props();

const seq: LIGHT_DARK_MODE[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];
let mode = $state<LIGHT_DARK_MODE>(AUTO_MODE);
const desktop = new MediaQuery(DESKTOP_QUERY);
const panelOpen = $derived($activePanel === "light-dark-panel");
let schemeSwitchButton = $state<HTMLButtonElement | undefined>();

onMount(() => {
	mode = getStoredTheme();
	const darkModePreference = window.matchMedia("(prefers-color-scheme: dark)");
	const changeThemeWhenSchemeChanged: Parameters<
		typeof darkModePreference.addEventListener<"change">
	>[1] = (_e) => {
		applyThemeToDocument(mode);
	};
	darkModePreference.addEventListener("change", changeThemeWhenSchemeChanged);
	return () => {
		darkModePreference.removeEventListener(
			"change",
			changeThemeWhenSchemeChanged,
		);
	};
});

function switchScheme(newMode: LIGHT_DARK_MODE) {
	mode = newMode;
	setTheme(newMode);
}

function toggleScheme() {
	let i = 0;
	for (; i < seq.length; i++) {
		if (seq[i] === mode) {
			break;
		}
	}
	switchScheme(seq[(i + 1) % seq.length]);
}

// 閉じたパネルは .float-panel-closed の visibility: hidden でタブ順から外れるため、
// トグルボタンにフォーカスが入った時点で開く。開かないままだと、キーボード利用者は
// テーマを選ぶボタンに届かない。
//
// 開閉を切り替えるのはフォーカスがこのコンポーネントを出入りしたときだけで、
// 内部での移動 (トグルボタン <-> パネル内のボタン) では何もしない。
// これにより Escape で閉じた直後にトグルボタンへフォーカスを戻しても、
// その focusin でパネルが開き直してしまうことがない。
function handleFocusIn(event: FocusEvent) {
	const wrapper = event.currentTarget as HTMLElement;
	const previous = event.relatedTarget;
	if (previous instanceof Node && wrapper.contains(previous)) return;
	if (desktop.current) activePanel.set("light-dark-panel");
}

function handleFocusOut(event: FocusEvent) {
	const wrapper = event.currentTarget as HTMLElement;
	// relatedTarget は次にフォーカスを受け取る要素。ドキュメント外へ出た場合は null。
	const next = event.relatedTarget;
	if (next instanceof Node && wrapper.contains(next)) return;
	closePanel("light-dark-panel");
}

function handleMouseEnter() {
	// Crossing the switch while typing must not cancel a pending search.
	if (!desktop.current || $activePanel || document.activeElement instanceof HTMLInputElement) return;
	activePanel.set("light-dark-panel");
}

function handleMouseLeave(event: MouseEvent) {
	if (!panelOpen) return;
	const wrapper = event.currentTarget as HTMLElement;
	// パネル内のボタンをクリックするとフォーカスがそこに残る。そのまま閉じると
	// 見えない要素にフォーカスリングが乗るので、開く起点のボタンへ戻してから閉じる。
	if (wrapper.contains(document.activeElement)) {
		schemeSwitchButton?.focus();
	}
	closePanel("light-dark-panel");
}
</script>

<!-- フォーカスとマウスの出入りはグループ全体で判定する。 -->
<fieldset
    aria-labelledby="scheme-switch"
    class="relative z-50"
    onmouseleave={handleMouseLeave}
    onfocusin={handleFocusIn}
    onfocusout={handleFocusOut}
>
    <button type="button" id="scheme-switch" bind:this={schemeSwitchButton}
            aria-label={locale === "ja" ? "表示テーマ" : "Light/Dark Mode"}
            class="relative btn-plain scale-animation rounded-lg h-11 w-11 active:scale-90"
            aria-controls={desktop.current ? "light-dark-panel" : undefined}
            aria-expanded={desktop.current ? panelOpen : undefined}
            onclick={toggleScheme}
            onmouseenter={handleMouseEnter}
    >
        <div class={["absolute", { "opacity-0": mode !== LIGHT_MODE }]}>
            <Icon icon={icons.light} class="text-[1.25rem]"></Icon>
        </div>
        <div class={["absolute", { "opacity-0": mode !== DARK_MODE }]}>
            <Icon icon={icons.dark} class="text-[1.25rem]"></Icon>
        </div>
        <div class={["absolute", { "opacity-0": mode !== AUTO_MODE }]}>
            <Icon icon={icons.auto} class="text-[1.25rem]"></Icon>
        </div>
    </button>

    <!-- 閉じている間は .float-panel-closed の visibility: hidden で隠れる。遷移の種類は変化後の
         状態のものが使われるので、閉じるときだけ transition-all で visibility をフェードの終わりまで
         visible に保ち、開くときは transition で visibility をすぐ切り替える。このパネルは
         フォーカスが入った時点で開くため、visibility まで遷移させると最初のフレームは hidden の
         ままで、すぐ続く Tab がテーマのボタンを飛ばしてしまう -->
    <div id="light-dark-panel" inert={!panelOpen} class={[
        "hidden lg:block absolute top-11 -right-2 pt-5",
        panelOpen ? "transition" : "float-panel-closed",
    ]}>
        <div class="card-base float-panel p-2">
            <!-- 選択中のテーマは current-theme-btn の見た目でしか伝わらないため、
                 aria-pressed で状態を非視覚的にも公開する。ここで role="radio" を
                 使わないのは、radiogroup にすると矢印キーでの移動と roving tabindex の
                 実装が必要になり、ネイティブ button の挙動から離れるため。 -->
            <button type="button"
                    class={[
                        "flex transition whitespace-nowrap items-center justify-start! w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5",
                        { "current-theme-btn": mode === LIGHT_MODE },
                    ]}
                    aria-pressed={mode === LIGHT_MODE}
                    onclick={() => switchScheme(LIGHT_MODE)}
            >
                <Icon icon={icons.light} class="text-[1.25rem] mr-3"></Icon>
                {i18n(I18nKey.lightMode, locale)}
            </button>
            <button type="button"
                    class={[
                        "flex transition whitespace-nowrap items-center justify-start! w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95 mb-0.5",
                        { "current-theme-btn": mode === DARK_MODE },
                    ]}
                    aria-pressed={mode === DARK_MODE}
                    onclick={() => switchScheme(DARK_MODE)}
            >
                <Icon icon={icons.dark} class="text-[1.25rem] mr-3"></Icon>
                {i18n(I18nKey.darkMode, locale)}
            </button>
            <button type="button"
                    class={[
                        "flex transition whitespace-nowrap items-center justify-start! w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium active:scale-95",
                        { "current-theme-btn": mode === AUTO_MODE },
                    ]}
                    aria-pressed={mode === AUTO_MODE}
                    onclick={() => switchScheme(AUTO_MODE)}
            >
                <Icon icon={icons.auto} class="text-[1.25rem] mr-3"></Icon>
                {i18n(I18nKey.systemMode, locale)}
            </button>
        </div>
    </div>
</fieldset>
