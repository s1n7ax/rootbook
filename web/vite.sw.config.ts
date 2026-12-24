import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

// The service worker is built after the app, because it lists the app's files.
const app = 'dist/app';
const files = readdirSync(app, { recursive: true, withFileTypes: true })
	.filter((f) => f.isFile() && f.name !== 'sw.js')
	.map((f) => join(f.parentPath, f.name).slice(app.length))
	.sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(app + f));

export default defineConfig({
	publicDir: false,
	define: {
		__FILES__: JSON.stringify(files),
		__VERSION__: JSON.stringify(hash.digest('hex').slice(0, 16)),
	},
	build: {
		outDir: app,
		emptyOutDir: false,
		lib: { entry: 'src/sw.ts', formats: ['iife'], name: 'sw', fileName: () => 'sw.js' },
	},
});
