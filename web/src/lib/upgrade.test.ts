import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import shared from '../../../testdata/upgrade-case.json';
import { readGarden, readMeta, readQueue, type StoredRecord } from './db.ts';
import { upgrader } from './upgrade.ts';

const before = shared.before as unknown as StoredRecord[];
const tree = before.find((r) => r.id === 't10')!;
const settings = before.find((r) => r.collection === 'settings')!;

/** Makes the copy that a device had before there were properties. */
function oldDevice(): Promise<void> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('rootbook', 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			const records = db.createObjectStore('records', { keyPath: ['collection', 'id'] });
			const queue = db.createObjectStore('queue', { keyPath: 'n', autoIncrement: true });
			db.createObjectStore('photos', { keyPath: 'id' });
			const meta = db.createObjectStore('meta');
			for (const r of before) records.put(r);
			queue.add({ id: 'c1', ops: [tree, { collection: 'contacts', id: 'gone', delete: true }] });
			queue.add({ id: 'c2', ops: [settings], refused: 'It was refused.' });
			meta.put({ fetchedAt: '', days: null }, 'forecast');
			meta.put('one', 'database');
		};
		req.onsuccess = () => {
			req.result.close();
			resolve();
		};
		req.onerror = () => reject(req.error);
	});
}

test('a device brings its copy and its waiting changes up to date', async () => {
	await oldDevice();
	const garden = await readGarden();
	const records = Object.entries(garden).flatMap(([collection, items]) =>
		items.map((item) => ({ collection, ...item })),
	);
	const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
	expect(records.sort(byId)).toEqual([...shared.after].sort(byId));

	const after = (id: string) => shared.after.find((r) => r.id === id);
	expect(await readQueue()).toEqual([
		{ n: 1, id: 'c1', ops: [after('t10'), { collection: 'contacts', id: 'gone', delete: true }] },
		{ n: 2, id: 'c2', ops: [after('app'), after('first')] },
	]);
	expect(await readMeta('database')).toBe(''); // so everything is loaded again
});

test("records that are today's already stay as they are", () => {
	const today = shared.after.filter((r) => r.id !== 't10') as unknown as StoredRecord[];
	expect(today.flatMap(upgrader([...today, tree]))).toEqual(today);
	expect(upgrader([...today, tree])(tree)).toEqual([shared.after.find((r) => r.id === 't10')]);
});
