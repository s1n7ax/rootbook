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
	firstProperty,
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
	#forecasts = $state.raw<db.Forecasts>({});
	#chosen = $state('');
	#now = $state(Date.now());

	settings = $derived({ ...defaultSettings, ...this.garden.settings[0]?.data });
	today = $derived(todayIn(this.settings.timeZone, new Date(this.#now)));
	jobs = $derived(dueJobs(this.garden, this.today));
	refused = $derived(this.queue.filter((c) => c.refused !== undefined));
	/** The records with a change that was not sent yet, as "collection/id". */
	#waiting = $derived(new Set(this.queue.flatMap((c) => c.ops.map((op) => `${op.collection}/${op.id}`))));
	/** Every property, in the order of their names. */
	properties = $derived([...this.garden.properties].sort((a, b) => inOrder(a.data.name, b.data.name)));
	/** With only one property, nothing about properties is shown. */
	several = $derived(this.properties.length > 1);
	/** The property that the lists show, or empty for all of them. */
	property = $derived(this.several && this.properties.some((p) => p.id === this.#chosen) ? this.#chosen : '');
	#propertyNames = $derived(new Map(this.properties.map((p) => [p.id, p.data.name])));
	/** Every tree, property by property, in the order of their IDs. */
	trees = $derived(
		[...this.garden.trees].sort(
			(a, b) =>
				inOrder(this.propertyName(a.data.property), this.propertyName(b.data.property)) ||
				inOrder(a.data.property, b.data.property) ||
				inOrder(a.data.treeId, b.data.treeId),
		),
	);
	#trees = $derived(new Map(this.garden.trees.map((t) => [t.id, t.data])));

	isWaiting(collection: Collection, id: string): boolean {
		return this.#waiting.has(`${collection}/${id}`);
	}

	find<C extends Collection>(collection: C, id: string): Data[C] | undefined {
		return (this.garden[collection] as Item<Data[C]>[]).find((r) => r.id === id)?.data;
	}

	treeIdOf(id: string): string {
		return this.#trees.get(id)?.treeId ?? '?';
	}

	/** Returns the property of a tree, or nothing when there is no such tree. */
	propertyOf(tree: string | null | undefined): string | undefined {
		return this.#trees.get(tree ?? '')?.property;
	}

	propertyName(id: string): string {
		return this.#propertyNames.get(id) ?? '';
	}

	/** Returns the property a form starts with: `wanted`, or else the one that is shown. */
	propertyFor(wanted?: string): string {
		if (wanted && this.#propertyNames.has(wanted)) return wanted;
		return this.property || (this.properties[0]?.id ?? firstProperty);
	}

	/** Returns where a material is kept: at each property, or in one place without a name. */
	placesOf(material: Pick<Data['materials'], 'separate'>): { id: string; name: string }[] {
		if (!material.separate) return [{ id: '', name: '' }];
		return this.properties.map((p) => ({ id: p.id, name: this.several ? p.data.name : '' }));
	}

	/** Whether the lists show something of this property, or about these trees. */
	shows(property: string, trees: string[] = []): boolean {
		if (!this.property || property === this.property) return true;
		return trees.some((t) => this.propertyOf(t) === this.property);
	}

	/** Shows one property, or all of them. This device remembers it. */
	async choose(property: string): Promise<void> {
		this.#chosen = property;
		await db.write(async (tx) => db.setMeta(tx, 'property', property));
	}

	/** Returns the coming rain at a property, or null when the forecast is missing. */
	rainAt(property: string): Rain[] | null {
		const forecast = this.#forecasts[property];
		if (!forecast || this.#now - Date.parse(forecast.fetchedAt) >= forecastLife) return null;
		return forecast.days;
	}

	/** Reads the copy on this device again, after this or another tab changed it. */
	async refresh(): Promise<void> {
		const [garden, queue, forecasts] = await Promise.all([
			db.readGarden(),
			db.readQueue(),
			db.readMeta('forecasts'),
		]);
		this.garden = garden;
		this.queue = queue;
		this.#forecasts = forecasts ?? {};
		this.#now = Date.now();
	}

	async start(): Promise<void> {
		this.signedIn = (await db.readMeta('signedIn')) ?? false;
		// Only here, because a refresh that began before a choice would undo it.
		this.#chosen = (await db.readMeta('property')) ?? '';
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
			await this.#loadForecasts();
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

	async #loadForecasts(): Promise<void> {
		const forecasts = await (await request('GET', '/api/forecast')).json();
		await db.write(async (tx) => db.setMeta(tx, 'forecasts', forecasts));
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
		this.#chosen = '';
		await this.refresh();
		channel?.postMessage('changed');
	}
}

/** Compares two names, so that "Coconut 2" comes before "Coconut 10". */
function inOrder(a: string, b: string): number {
	return a.localeCompare(b, 'en', { numeric: true });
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
