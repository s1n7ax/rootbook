// Sends the waiting changes to the server and brings back what changed there.
// The page and the service worker both use it.

import { type Queued, readMeta, readPhoto, readQueue, setMeta, takeOver, write } from './db.ts';

/** The server cannot be reached. Everything stays on this device until it can. */
export class OfflineError extends Error {
	override name = 'OfflineError';
}

/** This device is not signed in, or not any more. */
export class SignedOutError extends Error {
	override name = 'SignedOutError';
}

/** The server answered that it cannot do what was asked. The message is for the owner. */
export class RefusedError extends Error {
	override name = 'RefusedError';
	readonly status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

/**
 * Sends a request to the server.
 *
 * @throws {OfflineError} when the server cannot be reached.
 * @throws {SignedOutError} when this device has to sign in.
 * @throws {RefusedError} when the server refuses.
 */
export async function request(method: string, path: string, body?: BodyInit | object): Promise<Response> {
	const raw = body === undefined || body instanceof ArrayBuffer || body instanceof Blob;
	let res: Response;
	try {
		res = await fetch(path, {
			method,
			body: raw ? (body as BodyInit | undefined) : JSON.stringify(body),
			headers: raw ? {} : { 'Content-Type': 'application/json' },
		});
	} catch (err) {
		console.info('the server cannot be reached', err);
		throw new OfflineError('Rootbook cannot be reached.');
	}
	if (res.ok) return res;
	// A proxy answers like this while the server behind it is away.
	if (res.status === 502 || res.status === 503 || res.status === 504)
		throw new OfflineError('Rootbook cannot be reached.');
	const message = await res
		.json()
		.then((b: { error?: string }) => b.error)
		.catch(() => undefined);
	if (res.status === 401 && path !== '/api/login') throw new SignedOutError('Sign in again.');
	throw new RefusedError(res.status, message ?? `The server answered with status ${res.status}.`);
}

const batch = 50;

/**
 * Sends every waiting change, in order, and takes over what is new. Only one
 * sync runs at a time, in whichever tab or worker. Sending a change twice is
 * harmless, because the server knows its id.
 *
 * @throws {OfflineError} when the server cannot be reached.
 * @throws {SignedOutError} when this device has to sign in.
 */
export function sync(): Promise<void> {
	return alone(async () => {
		for (;;) {
			const waiting = (await readQueue()).filter((c) => c.refused === undefined);
			const changes = waiting.slice(0, batch);
			const refusedPhotos = await sendPhotos(changes);
			const res = await request('POST', '/api/sync', {
				database: (await readMeta('database')) ?? '',
				since: (await readMeta('since')) ?? 0,
				changes: changes.filter((c) => !refusedPhotos.has(c.id)).map(({ id, ops }) => ({ id, ops })),
			});
			const answer = await res.json();
			for (const [id, refused] of refusedPhotos) answer.results.push({ id, refused });
			await takeOver(answer);
			if (waiting.length <= batch) return;
		}
	});
}

/** Sends the pictures that belong to the changes, and returns the refused ones. */
async function sendPhotos(changes: Queued[]): Promise<Map<string, string>> {
	const refused = new Map<string, string>();
	for (const change of changes)
		for (const op of change.ops) {
			if (op.collection !== 'photos' || op.delete) continue;
			const photo = await readPhoto(op.id);
			if (!photo) continue; // only its note or date changed, or the server will say it is missing
			try {
				await request('PUT', `/api/photos/${op.id}`, photo.bytes);
			} catch (err) {
				if (!(err instanceof RefusedError)) throw err;
				console.warn('a photo was refused', err);
				refused.set(change.id, err.message);
			}
		}
	return refused;
}

let last: Promise<unknown> = Promise.resolve();

/** Runs one task at a time. Browsers have locks only on HTTPS pages. */
function alone(task: () => Promise<void>): Promise<void> {
	if ('locks' in navigator) return navigator.locks.request('rootbook-sync', task);
	const run = last.then(task, task);
	last = run.catch(() => {});
	return run;
}

export function markSignedIn(signedIn: boolean): Promise<void> {
	return write(async (tx) => setMeta(tx, 'signedIn', signedIn));
}
