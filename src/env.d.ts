// astro/client が宣言する ImportMetaEnv にマージされる (declaration merging)
interface ImportMetaEnv {
	// Generated once by astro.config.mjs, independent of the build host.
	readonly SITE_BUILD_ID: string;
	// GA4 の測定 ID (G-XXXXXXXXXX)。未設定なら GA タグは出力されない。
	readonly PUBLIC_GA_MEASUREMENT_ID?: string;
	// The existing build flag enables both Posts and Bits with the D1 Worker.
	readonly PUBLIC_BITS_REACTIONS?: string;
}
