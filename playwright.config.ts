import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "./tests/ui",
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: 0,
	// Share one preview server while keeping each browser serial in CI.
	workers: process.env.CI ? 2 : undefined,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: "http://127.0.0.1:4325",
		locale: "ja-JP",
		reducedMotion: "reduce",
		timezoneId: "Asia/Tokyo",
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			workers: process.env.CI ? 1 : undefined,
			use: {
				...devices["Desktop Chrome"],
				viewport: { width: 1280, height: 720 },
				colorScheme: "light",
			},
		},
		{
			name: "webkit",
			// Only the raw HTTP responses are checked once, in the desktop project.
			testIgnore: "**/discovery.spec.ts",
			workers: process.env.CI ? 1 : undefined,
			use: {
				...devices["Desktop Safari"],
				viewport: { width: 1280, height: 720 },
				colorScheme: "light",
			},
		},
	],
	webServer: {
		command: "pnpm preview --host 127.0.0.1 --port 4325",
		env: {
			ASTRO_PREVIEW_BACKGROUND: "0",
		},
		url: "http://127.0.0.1:4325/",
		reuseExistingServer: false,
		timeout: 60_000,
	},
});
