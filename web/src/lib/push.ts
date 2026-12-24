import { request } from './sync.ts';

export type PushState = 'on' | 'off' | 'blocked' | 'impossible';

/** Notifications cannot be turned on. The message says what to do. */
export class NotificationsError extends Error {
	override name = 'NotificationsError';
}

const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription(): Promise<PushSubscription | null> {
	const registration = await navigator.serviceWorker.getRegistration();
	return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
	if (!possible()) return 'impossible';
	if (Notification.permission === 'denied') return 'blocked';
	return (await subscription()) ? 'on' : 'off';
}

/**
 * Turns the reminders on for this device.
 *
 * @throws {NotificationsError} when the owner or the browser does not allow it.
 */
export async function turnOn(): Promise<void> {
	if ((await Notification.requestPermission()) !== 'granted')
		throw new NotificationsError(
			'Your browser does not allow notifications for Rootbook. Allow them in its settings.',
		);
	const { key } = await (await request('GET', '/api/push/key')).json();
	const registration = await navigator.serviceWorker.ready;
	const options = { userVisibleOnly: true, applicationServerKey: key };
	const subscribe = () => registration.pushManager.subscribe(options);
	const sub = await subscribe()
		.catch(async (err) => {
			// A subscription with the keys of an earlier server stands in the way.
			console.warn('the first try to subscribe failed', err);
			await (await subscription())?.unsubscribe();
			return subscribe();
		})
		.catch((err) => {
			console.error('the browser cannot subscribe', err);
			throw new NotificationsError(
				'The browser could not turn notifications on. Check that this device is online.',
			);
		});
	await request('PUT', '/api/push/subscription', sub.toJSON());
}

export async function turnOff(): Promise<void> {
	const sub = await subscription();
	if (!sub) return;
	await request('DELETE', '/api/push/subscription', { endpoint: sub.endpoint });
	await sub.unsubscribe();
}

/** Tells the server about this device's subscription again, in case either side lost it. */
export async function renew(): Promise<void> {
	if (!possible() || Notification.permission !== 'granted') return;
	const sub = await subscription();
	if (sub) await request('PUT', '/api/push/subscription', sub.toJSON());
}
