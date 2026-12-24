// What the screens show: the copy of the records on this device, and how the
// sync is doing. Screens change records only through save().

import { todayIn } from './dates.ts';
import * as db from './db.ts';
import { dueJobs, type Rain } from './due.ts';
import {
	type Collection,
	type Data,
	defaultSettings,
	emptyGarden,
	type Garden,
	type Item,
	newId,
	type Op,
	type Tree,
} from './model.ts';
import { forget, markSignedIn, OfflineError, request, SignedOutError, sync } from './sync.ts';

type SyncState = 'done' | 'busy' | 'offline' | 'failed';

/** A forecast older than this counts as missing. */
const forecastLife = 24 * 3_600_000;

class App {
	started = $state(false);
	signedIn = $state(false);
	garden = $state.raw<Garden>(emptyGarden());
	queue = $state.raw<db.Queued[]>([]);
	syncState = $state<SyncState>('done');
	forecast = $state.raw<{ fetchedAt: string; days: Rain[] | null } | undefined>();
	#now = $state(Date.now());

	settings = $derived({ ...defaultSettings, ...this.garden.settings[0]?.data });
	today = $derived(todayIn(this.settings.timeZone, new Date(this.#now)));
	jobs = $derived(dueJobs(this.garden, this.today));
	/** The coming rain, or null when the forecast is missing. */
	rain = $derived(
		this.forecast?.days && this.#now - Date.parse(this.forecast.fetchedAt) < forecastLife
			? this.forecast.days
			: null,
	);
	refused = $derived(this.queue.filter((c) => c.refused !== undefined));
	/** The records with a change that was not sent yet, as "collection/id". */
	#waiting = $derived(new Set(this.queue.flatMap((c) => c.ops.map((op) => `${op.collection}/${op.id}`))));
	/** Every tree, in the order of their IDs. */
	trees = $derived(
		[...this.garden.trees].sort((a, b) =>
			a.data.treeId.localeCompare(b.data.treeId, 'en', { numeric: true }),
		),
	);
	#treeIds = $derived(new Map(this.garden.trees.map((t) => [t.id, t.data.treeId])));

	isWaiting(collection: Collection, id: string): boolean {
		return this.#waiting.has(`${collection}/${id}`);
	}

	find<C extends Collection>(collection: C, id: string): Data[C] | undefined {
		return (this.garden[collection] as Item<Data[C]>[]).find((r) => r.id === id)?.data;
	}

	treeIdOf(id: string): string {
		return this.#treeIds.get(id) ?? '?';
	}

	/** Reads the copy on this device again, after this or another tab changed it. */
	async refresh(): Promise<void> {
		const [garden, queue, forecast] = await Promise.all([
			db.readGarden(),
			db.readQueue(),
			db.readMeta('forecast'),
		]);
		this.garden = garden;
		this.queue = queue;
		this.forecast = forecast;
		this.#now = Date.now();
	}

	async start(): Promise<void> {
		this.signedIn = (await db.readMeta('signedIn')) ?? false;
		if (this.signedIn) await this.refresh();
		this.started = true;
		channel?.addEventListener('message', () => void this.refresh());
		addEventListener('online', () => void this.sync());
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') void this.sync();
		});
		setInterval(() => {
			this.#now = Date.now();
			if (document.visibilityState === 'visible') void this.sync();
		}, 60_000);
		await this.sync();
	}

	/** Changes records on this device at once, and sends the change when it can. */
	async save(ops: Op[], photos: db.StoredPhoto[] = []): Promise<void> {
		await db.commit(newId(), ops, photos);
		await this.refresh();
		channel?.postMessage('changed');
		void this.sync();
	}

	/** Sends what waits and takes over what is new. It never fails; syncState says how it went. */
	async sync(): Promise<void> {
		if (!this.signedIn) return;
		this.syncState = 'busy';
		try {
			await sync();
			this.syncState = 'done';
			await this.#loadForecast();
		} catch (err) {
			if (err instanceof SignedOutError) {
				await markSignedIn(false);
				this.signedIn = false;
				this.syncState = 'done';
				return;
			}
			this.syncState = err instanceof OfflineError ? 'offline' : 'failed';
			if (this.syncState === 'failed') console.error('the sync failed', err);
		}
		await this.refresh();
		if (this.queue.length > this.refused.length) await sendInBackground();
		if (this.syncState === 'done') void this.#fetchPhotos();
	}

	async #loadForecast(): Promise<void> {
		const forecast = await (await request('GET', '/api/forecast')).json();
		await db.write(async (tx) => db.setMeta(tx, 'forecast', forecast));
	}

	#fetching = false;

	/** Loads the photos that are not on this device yet, one after the other. */
	async #fetchPhotos(): Promise<void> {
		if (this.#fetching) return;
		this.#fetching = true;
		try {
			const here = new Set(await db.readPhotoIds());
			for (const { id } of this.garden.photos) if (!here.has(id)) await loadPhoto(id);
		} catch (err) {
			// The device is full or offline. A photo is loaded again when it is shown.
			console.info('some photos were not loaded', err);
		} finally {
			this.#fetching = false;
		}
	}

	/** @throws {RefusedError | OfflineError} when the device is not signed in after it. */
	async signIn(password: string): Promise<void> {
		await request('POST', '/api/login', { password });
		await markSignedIn(true);
		await this.refresh();
		this.signedIn = true;
		await this.sync();
	}

	/** Signs this device out and removes its copy. */
	async signOut(): Promise<void> {
		await request('POST', '/api/logout').catch((err) => {
			if (!(err instanceof SignedOutError)) throw err;
		});
		await forget();
		this.signedIn = false;
		await this.refresh();
		channel?.postMessage('changed');
	}
}

const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('rootbook') : undefined;

export const app = new App();

/** Asks the browser to send what waits once there is a network, where it can. */
async function sendInBackground(): Promise<void> {
	const registration = await navigator.serviceWorker?.getRegistration();
	// Background Sync is not in every browser, nor in TypeScript's types.
	const background = (registration as unknown as { sync?: { register(tag: string): Promise<void> } })?.sync;
	await background?.register('send').catch((err) => console.info('no background sync', err));
}

/** Returns a photo from this device, or loads it from the server and keeps it. */
export async function loadPhoto(id: string): Promise<Blob> {
	const here = await db.readPhoto(id);
	if (here) return new Blob([here.bytes], { type: here.type });
	const blob = await (await request('GET', `/api/photos/${id}`)).blob();
	await db.savePhoto({ id, bytes: await blob.arrayBuffer(), type: blob.type });
	return blob;
}

/** Suggests the next free tree ID, such as P04 after P03. */
export function nextTreeId(trees: Item<Tree>[]): string {
	const numbers = usedTreeIds(trees).flatMap((id) => /^P(\d+)$/.exec(id)?.slice(1).map(Number) ?? []);
	return 'P' + String(Math.max(0, ...numbers) + 1).padStart(2, '0');
}

/** Returns every ID that a tree has or ever had. */
export function usedTreeIds(trees: Item<Tree>[]): string[] {
	return trees.flatMap((t) => [t.data.treeId, ...(t.data.formerIds ?? [])]);
}
