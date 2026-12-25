/// <reference lib="webworker" />
// Keeps the app itself on the device, sends waiting changes in the background,
// and shows the reminders.

import { sync } from './lib/sync.ts';

declare const self: ServiceWorkerGlobalScope;
declare const __FILES__: string[];
declare const __VERSION__: string;

const cacheName = `app-${__VERSION__}`;

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(cacheName);
			await cache.addAll(__FILES__.map((f) => new Request(f, { cache: 'reload' })));
			await self.skipWaiting();
		})(),
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) if (name !== cacheName) await caches.delete(name);
			await self.clients.claim();
		})(),
	);
});

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/'))
		return;
	const name = event.request.mode === 'navigate' ? '/index.html' : url.pathname;
	event.respondWith(caches.match(name, { cacheName }).then((hit) => hit ?? fetch(event.request)));
});

self.addEventListener('sync', (event) => {
	(event as ExtendableEvent).waitUntil(
		sync().then(() => {
			const channel = new BroadcastChannel('rootbook');
			channel.postMessage('changed');
			channel.close();
		}),
	);
});

self.addEventListener('push', (event) => {
	const message = event.data?.json() ?? { title: 'Rootbook', body: 'Something is due.' };
	event.waitUntil(
		self.registration.showNotification(message.title, {
			body: message.body,
			icon: '/icon-192.png',
			badge: '/badge-96.png',
			tag: 'due',
		}),
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(
		(async () => {
			const [open] = await self.clients.matchAll({ type: 'window' });
			if (!open) return void (await self.clients.openWindow('/'));
			open.postMessage({ go: '/' });
			await open.focus();
		})(),
	);
});
