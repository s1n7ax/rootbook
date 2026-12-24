import { defineConfig } from '@playwright/test';

// The tests start the built program themselves (see e2e/rig.ts), so build it first:
// npm run build && (cd .. && go build -o rootbook .)
export default defineConfig({
	testDir: 'e2e',
	fullyParallel: true,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: 'list',
	use: {
		viewport: { width: 390, height: 844 },
		locale: 'en-GB',
		timezoneId: 'Asia/Colombo',
		screenshot: 'only-on-failure',
		// The small headless browser has no notifications.
		channel: 'chromium',
		// For a machine where "playwright install" does not work, such as NixOS.
		launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
	},
});
