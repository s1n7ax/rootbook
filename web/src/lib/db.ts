// The full copy of the records on this device, and the queue of changes that
// still have to be sent. The page and the service worker both use it.

import { type Collection, type Data, emptyGarden, type Garden, type Op } from './model.ts';
import type { Rain } from './due.ts';
import { newProperty, upgrader } from './upgrade.ts';

export type StoredRecord = { collection: Collection; id: string; data: Data[Collection] };

/** A change that waits to be sent. `n` gives the order. */
export type Queued = {
	n: number;
	id: string;
	ops: Op[];
	/** Why the server refused it, when it did. */
	refused?: string;
};

export type StoredPhoto = { id: string; bytes: ArrayBuffer; type: string };

/** The forecast for each property that has one, by its id. */
export type Forecasts = Record<string, { fetchedAt: string; days: Rain[] }>;

type Meta = {
	/** Whether this device has signed in and not signed out since. */
	signedIn: boolean;
	/** Which server database the copy is of, and up to where it is complete. */
	database: string;
	since: number;
	forecasts: Forecasts;
	/** The property that the lists show, or empty for all of them. */
	property: string;
};

const stores = ['records', 'queue', 'photos', 'meta'] as const;

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
	opened ??= new Promise((resolve, reject) => {
		const req = indexedDB.open('rootbook', 2);
		req.onupgradeneeded = ({ oldVersion }) => {
			// A failure aborts the transaction, and the device keeps what it had.
			if (oldVersion === 1) return void upgrade(req.transaction!);
			const db = req.result;
			db.createObjectStore('records', { keyPath: ['collection', 'id'] });
			db.createObjectStore('queue', { keyPath: 'n', autoIncrement: true });
			db.createObjectStore('photos', { keyPath: 'id' });
			db.createObjectStore('meta');
		};
		req.onsuccess = () => {
			req.result.onclose = () => (opened = undefined);
			// Another window of a newer version waits until this one lets go.
			req.result.onversionchange = () => {
				req.result.close();
				opened = undefined;
			};
			resolve(req.result);
		};
		req.onerror = () => {
			opened = undefined;
			reject(req.error);
		};
	});
	return opened;
}

/**
 * Brings a copy from before there were properties up to date, with the changes that
 * wait. The next sync loads everything again, and the server judges every change
 * again, because an old page may have sent some in their old shape.
 */
async function upgrade(tx: IDBTransaction): Promise<void> {
	try {
		const records = tx.objectStore('records');
		const old: StoredRecord[] = await done(records.getAll());
		const upgrade = upgrader(old);
		if (old.length > 0 && !old.some((r) => r.collection === 'properties'))
			records.put({ collection: 'properties', ...newProperty });
		for (const r of old.flatMap(upgrade)) records.put(r);
		const queue = tx.objectStore('queue');
		for (const { refused: _, ...change } of (await done(queue.getAll())) as Queued[])
			queue.put({
				...change,
				ops: change.ops.flatMap((op): Op[] => (op.delete ? [op] : upgrade(op as StoredRecord))),
			});
		tx.objectStore('meta').delete('forecast');
		setMeta(tx, 'database', '');
	} catch (err) {
		console.error('the copy on this device was not brought up to date', err);
		tx.abort();
	}
}

/** Waits for one request. */
export function done<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

/**
 * Runs `work` in one transaction over everything, and returns once it is on the
 * disk. When `work` fails, nothing is written. `work` may only wait for requests
 * of the transaction.
 */
export async function write<T>(work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
	const tx = (await open()).transaction(stores, 'readwrite', { durability: 'strict' });
	const finished = new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onabort = () => reject(tx.error);
	});
	try {
		const result = await work(tx);
		await finished;
		return result;
	} catch (err) {
		finished.catch(() => {});
		try {
			tx.abort();
		} catch {
			// It was aborted already, which is what we want.
		}
		throw err;
	}
}

async function read<T>(
	store: (typeof stores)[number],
	get: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
	return done(get((await open()).transaction(store).objectStore(store)));
}

export async function readGarden(): Promise<Garden> {
	const garden = emptyGarden();
	for (const r of (await read('records', (s) => s.getAll())) as StoredRecord[])
		(garden[r.collection] as { id: string; data: Data[Collection] }[]).push({ id: r.id, data: r.data });
	return garden;
}

export function readQueue(): Promise<Queued[]> {
	return read('queue', (s) => s.getAll());
}

export function readMeta<K extends keyof Meta>(key: K): Promise<Meta[K] | undefined> {
	return read('meta', (s) => s.get(key));
}

export function setMeta<K extends keyof Meta>(tx: IDBTransaction, key: K, value: Meta[K]): void {
	tx.objectStore('meta').put(value, key);
}

export function readPhoto(id: string): Promise<StoredPhoto | undefined> {
	return read('photos', (s) => s.get(id));
}

export function readPhotoIds(): Promise<string[]> {
	return read('photos', (s) => s.getAllKeys() as IDBRequest<string[]>);
}

export async function hasPhotoRecord(id: string): Promise<boolean> {
	return (await read('records', (s) => s.count(['photos', id]))) > 0;
}

/** Keeps a photo from the server, unless this device was signed out meanwhile. */
export function savePhoto(photo: StoredPhoto): Promise<void> {
	return write(async (tx) => {
		if (await done(tx.objectStore('meta').get('signedIn'))) tx.objectStore('photos').put(photo);
	});
}

/** Records that go when the record they belong to goes, as on the server. */
const children: Partial<Record<Collection, [Collection, string][]>> = {
	entries: [['photos', 'entry']],
	purchases: [['photos', 'purchase']],
	materials: [
		['counts', 'material'],
		['postponements', 'material'],
	],
	properties: [['counts', 'property']],
};

async function apply(tx: IDBTransaction, op: Op): Promise<void> {
	const records = tx.objectStore('records');
	if (!op.delete) {
		records.put({ collection: op.collection, id: op.id, data: op.data });
		return;
	}
	records.delete([op.collection, op.id]);
	if (op.collection === 'photos') tx.objectStore('photos').delete(op.id);
	for (const [collection, field] of children[op.collection] ?? []) {
		const all: StoredRecord[] = await done(records.getAll(IDBKeyRange.bound([collection], [collection, []])));
		for (const r of all)
			if ((r.data as Record<string, unknown>)[field] === op.id)
				await apply(tx, { collection, id: r.id, delete: true });
	}
}

const same = (a: Op, b: Op) => a.collection === b.collection && a.id === b.id;

/**
 * Makes a change on this device and puts it in the queue. When it corrects a
 * record in a refused change, it takes that change's place in the queue, so the
 * changes that depend on it can follow.
 */
export async function commit(id: string, ops: Op[], photos: StoredPhoto[] = []): Promise<void> {
	await write(async (tx) => {
		for (const p of photos) tx.objectStore('photos').put(p);
		for (const op of ops) await apply(tx, op);

		const queue = tx.objectStore('queue');
		let rest = ops;
		let corrected = false;
		for (const change of (await done(queue.getAll())) as Queued[]) {
			if (change.refused === undefined) continue;
			const newer = (old: Op) => rest.find((op) => same(op, old));
			const fixed = change.ops.map((old) => newer(old) ?? old);
			if (fixed.some((op, i) => op !== change.ops[i])) {
				rest = rest.filter((op) => !change.ops.some((old) => same(op, old)));
				corrected = true;
			}
			if (corrected) queue.put({ n: change.n, id: change.id, ops: fixed });
		}
		if (rest.length > 0) queue.add({ id, ops: rest });
	});
}

/** Lets the server judge every refused change again. */
export function retryRefused(): Promise<void> {
	return write(async (tx) => {
		const queue = tx.objectStore('queue');
		for (const { refused, ...change } of (await done(queue.getAll())) as Queued[])
			if (refused !== undefined) queue.put(change);
	});
}

/** Throws a refused change away. The next sync brings back what it replaced. */
export function discard(n: number): Promise<void> {
	return write(async (tx) => {
		const queue = tx.objectStore('queue');
		const change: Queued | undefined = await done(queue.get(n));
		for (const op of change?.ops ?? [])
			if (op.collection === 'photos') tx.objectStore('photos').delete(op.id);
		queue.delete(n);
		setMeta(tx, 'database', '');
	});
}

/** Removes everything from this device. */
export function clear(): Promise<void> {
	return write(async (tx) => {
		for (const s of stores) tx.objectStore(s).clear();
	});
}

export type ServerRecord = { collection: Collection; id: string; deleted?: boolean; data?: Data[Collection] };
export type SyncAnswer = {
	database: string;
	seq: number;
	results: { id: string; refused?: string }[];
	records: ServerRecord[];
};

/**
 * Takes over what the server answered. A record with a change that still waits
 * here keeps its local version until that change is sent.
 */
export async function takeOver(answer: SyncAnswer): Promise<void> {
	await write(async (tx) => {
		const queue = tx.objectStore('queue');
		const records = tx.objectStore('records');
		const refused = new Map(answer.results.map((r) => [r.id, r.refused]));
		const waiting = new Set<string>();
		const key = (r: { collection: Collection; id: string }) => `${r.collection}/${r.id}`;
		for (const change of (await done(queue.getAll())) as Queued[]) {
			const reason = refused.get(change.id);
			if (refused.has(change.id) && !reason) {
				queue.delete(change.n);
				continue;
			}
			if (reason) queue.put({ ...change, refused: reason });
			for (const op of change.ops) waiting.add(key(op));
		}
		if ((await done(tx.objectStore('meta').get('database'))) !== answer.database)
			for (const r of (await done(records.getAll())) as StoredRecord[])
				if (!waiting.has(key(r))) records.delete([r.collection, r.id]);
		for (const r of answer.records) {
			if (waiting.has(key(r))) continue;
			if (r.deleted) {
				records.delete([r.collection, r.id]);
				if (r.collection === 'photos') tx.objectStore('photos').delete(r.id);
			} else records.put({ collection: r.collection, id: r.id, data: r.data });
		}
		setMeta(tx, 'database', answer.database);
		setMeta(tx, 'since', answer.seq);
	});
}
