import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, test as base, expect, type Page } from '@playwright/test';

export { expect };
export const password = 'a made-up password';

/** The built program with its own data folder, and a weather service that the test controls. */
export class Rootbook {
	url = '';
	/** The rain the weather service answers with, or undefined while it is away. */
	rain: { date: string; mm: number }[] | undefined;
	password = password;
	#data = mkdtempSync(join(tmpdir(), 'rootbook-e2e-'));
	#process: ChildProcess | undefined;
	#port = 0;
	#weather = createServer((_, res) => {
		res.statusCode = this.rain ? 200 : 503;
		res.end(
			JSON.stringify({
				daily: { time: this.rain?.map((r) => r.date), precipitation_sum: this.rain?.map((r) => r.mm) },
			}),
		);
	});

	async start(): Promise<void> {
		if (!this.#port) {
			await new Promise<void>((ok) => this.#weather.listen(0, '127.0.0.1', ok));
			const free = createServer();
			await new Promise<void>((ok) => free.listen(0, '127.0.0.1', ok));
			this.#port = (free.address() as AddressInfo).port;
			await new Promise((ok) => free.close(ok));
			this.url = `http://localhost:${this.#port}`;
		}
		this.#process = spawn(resolve('../rootbook'), {
			stdio: ['ignore', 'ignore', process.env.DEBUG ? 'inherit' : 'ignore'],
			env: {
				ROOTBOOK_PASSWORD: this.password,
				ROOTBOOK_DATA: this.#data,
				ROOTBOOK_ADDR: `127.0.0.1:${this.#port}`,
				ROOTBOOK_FORECAST_URL: `http://127.0.0.1:${(this.#weather.address() as AddressInfo).port}`,
			},
		});
		await expect
			.poll(
				() =>
					fetch(`${this.url}/healthz`).then(
						(r) => r.status,
						() => 0,
					),
				{ timeout: 20_000 },
			)
			.toBe(204);
	}

	async stop(): Promise<void> {
		const running = this.#process;
		if (!running) return;
		this.#process = undefined;
		await new Promise((ok) => {
			running.once('exit', ok);
			running.kill();
		});
	}

	async remove(): Promise<void> {
		await this.stop();
		this.#weather.close();
		rmSync(this.#data, { recursive: true, force: true });
	}
}

/** Opens the app on another device that is signed in, optionally on another day. */
export async function device(browser: Browser, rootbook: Rootbook, now?: string): Promise<Page> {
	const context = await browser.newContext({ baseURL: rootbook.url, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	if (now) await page.clock.install({ time: new Date(now) });
	await page.goto('/');
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('navigation')).toBeVisible();
	return page;
}

export async function addTree(page: Page, id: string, planted = '', kind = 'Coconut'): Promise<void> {
	await page.goto('/trees/new');
	await page.getByLabel('Tree ID').fill(id);
	await page.getByLabel('Kind').fill(kind);
	await page.getByLabel('Planted on').fill(planted);
	if (planted) await page.getByLabel('Status').selectOption('planted');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('heading', { name: 'Trees' })).toBeVisible();
}

/** Waits until this device has sent everything. */
export async function sent(page: Page): Promise<void> {
	await page.goto('/waiting');
	await expect(page.getByText('Everything on this device was sent.')).toBeVisible();
}

/** A real picture, made in the browser. */
export async function picture(page: Page): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
	const data = await page.evaluate(() => {
		const canvas = document.createElement('canvas');
		canvas.width = 3000;
		canvas.height = 1500;
		const c = canvas.getContext('2d')!;
		c.fillStyle = '#0a5c42';
		c.fillRect(0, 0, 3000, 1500);
		c.fillStyle = '#ffd43b';
		c.fillRect(1000, 500, 1000, 500);
		return canvas.toDataURL('image/jpeg').split(',')[1]!;
	});
	return { name: 'garden.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') };
}

export const test = base.extend<{ rootbook: Rootbook }>({
	rootbook: async ({ browser }, use) => {
		const rootbook = new Rootbook();
		await rootbook.start();
		await use(rootbook);
		for (const context of browser.contexts()) await context.close();
		await rootbook.remove();
	},
});
