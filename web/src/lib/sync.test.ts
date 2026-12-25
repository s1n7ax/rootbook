import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import { clear, commit, discard, readGarden, readPhoto, readQueue, type ServerRecord } from './db.ts';
import { type Contact, type Entry, put, remove, type Tree } from './model.ts';
import { OfflineError, sync } from './sync.ts';

// A stand-in for the server that keeps to its rules for ids and order.
let online = true;
let database = 'one';
let records: (ServerRecord & { seq: number })[] = [];
let applied: string[] = [];
let uploads: string[] = [];
let loseAnswer = false;

function apply(change: { id: string; ops: ServerRecord[] }): string | undefined {
	if (applied.includes(change.id)) return undefined;
	const find = (c: string, id: string) =>
		records.find((r) => r.collection === c && r.id === id && !r.deleted);
	for (const op of change.ops as (ServerRecord & { delete?: boolean })[]) {
		if (op.collection === 'trees') {
			const id = (op.data as Tree).treeId;
			if (records.some((r) => r.collection === 'trees' && r.id !== op.id && (r.data as Tree).treeId === id))
				return `${id} is already used`;
		}
		if (op.collection === 'entries' && !op.delete)
			for (const t of (op.data as Entry).trees) if (!find('trees', t)) return 'no such tree';
		if (op.collection === 'photos' && !op.delete && !uploads.includes(op.id)) return 'no picture';
		const seq = Math.max(0, ...records.map((r) => r.seq)) + 1;
		records = records.filter((r) => r.collection !== op.collection || r.id !== op.id);
		records.push({ collection: op.collection, id: op.id, seq, deleted: op.delete, data: op.data });
	}
	applied.push(change.id);
	return undefined;
}

vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
	if (!online) throw new TypeError('no network');
	if (path.startsWith('/api/photos/')) {
		uploads.push(path.slice('/api/photos/'.length));
		return new Response(null, { status: 204 });
	}
	const body = JSON.parse(init.body as string);
	const results = body.changes.map((c: { id: string; ops: ServerRecord[] }) => ({
		id: c.id,
		refused: apply(c),
	}));
	if (loseAnswer) {
		loseAnswer = false;
		throw new TypeError('the connection broke');
	}
	const since = body.database === database ? body.since : 0;
	const news = records.filter((r) => r.seq > since);
	return Response.json({ database, results, records: news, seq: Math.max(since, ...news.map((r) => r.seq)) });
});

const tree = (treeId: string) => ({ treeId, kind: 'Coconut', status: 'planted' }) as Tree;
const entry = (details: string, ...trees: string[]) =>
	({ date: '2026-12-24', trees, action: 'Other', details, createdAt: '2026-12-24T08:00:00Z' }) as Entry;
const contact = (name: string) => ({ name }) as Contact;
const names = async () => (await readGarden()).contacts.map((c) => c.data.name).sort();

beforeEach(async () => {
	online = true;
	database = 'one';
	records = [];
	applied = [];
	uploads = [];
	await clear();
});

test('a change made offline is kept, and sent once although an answer gets lost', async () => {
	online = false;
	const bytes = new ArrayBuffer(3);
	await commit('c1', [put('trees', 'a', tree('T01'))]);
	await commit(
		'c2',
		[
			put('entries', 'e', entry('from the garden', 'a')),
			put('photos', 'p', { date: '2026-12-24', note: '', entry: 'e', createdAt: '' }),
		],
		[{ id: 'p', bytes, type: 'image/jpeg' }],
	);
	await expect(sync()).rejects.toBeInstanceOf(OfflineError);
	expect((await readGarden()).entries).toHaveLength(1);
	expect(await readQueue()).toHaveLength(2);

	online = true;
	loseAnswer = true;
	await expect(sync()).rejects.toBeInstanceOf(OfflineError);
	expect(await readQueue()).toHaveLength(2);
	await sync();
	expect(await readQueue()).toEqual([]);
	expect(applied).toEqual(['c1', 'c2']);
	expect(new Set(uploads)).toEqual(new Set(['p']));
	expect(records.filter((r) => r.collection === 'entries')).toHaveLength(1);
	expect((await readPhoto('p'))?.bytes.byteLength).toBe(3);
});

test('news from another device arrives, but not over a change that still waits', async () => {
	await commit('c1', [put('contacts', 'x', contact('Old'))]);
	await sync();
	apply({
		id: 'other',
		ops: [put('contacts', 'x', contact('Theirs')), put('contacts', 'y', contact('New'))],
	});
	const answers = sync();
	await commit('c2', [put('contacts', 'x', contact('Mine'))]);
	await answers;
	expect(await names()).toEqual(['Mine', 'New']);
	await sync();
	expect(await names()).toEqual(['Mine', 'New']);
	apply({ id: 'other2', ops: [remove('contacts', 'y')] as ServerRecord[] });
	await sync();
	expect(await names()).toEqual(['Mine']);
});

test('a refused tree is corrected in its place, and what depends on it follows', async () => {
	apply({ id: 'other', ops: [put('trees', 'z', tree('T01'))] });
	await commit('c1', [put('trees', 'a', tree('T01'))]);
	await commit('c2', [put('entries', 'e', entry('planted', 'a'))]);
	await sync();
	expect((await readQueue()).map((c) => c.refused)).toEqual(['T01 is already used', 'no such tree']);
	await commit('c3', [put('trees', 'a', tree('T02'))]);
	await sync();
	expect(await readQueue()).toEqual([]);
	expect((await readGarden()).trees.map((t) => t.data.treeId).sort()).toEqual(['T01', 'T02']);
	expect(records.filter((r) => r.collection === 'entries')).toHaveLength(1);
});

test('a discarded change leaves what the server has', async () => {
	apply({ id: 'other', ops: [put('trees', 'z', tree('T01'))] });
	await commit('c1', [put('trees', 'a', tree('T01'))]);
	await sync();
	await discard((await readQueue())[0]!.n);
	await sync();
	expect((await readGarden()).trees.map((t) => t.id)).toEqual(['z']);
});

test('another server database replaces the copy, and waiting changes stay', async () => {
	await commit('c1', [put('contacts', 'x', contact('Old'))]);
	await sync();
	database = 'two';
	records = [];
	applied = [];
	await commit('c2', [put('contacts', 'y', contact('Waiting'))]);
	await sync();
	expect(await names()).toEqual(['Waiting']);
});

test('deleting an entry deletes its photos', async () => {
	await commit('c1', [
		put('trees', 'a', tree('T01')),
		put('entries', 'e', entry('', 'a')),
		put('photos', 'p', { date: '2026-12-24', note: '', entry: 'e', createdAt: '' }),
	]);
	await commit('c2', [remove('entries', 'e')]);
	const g = await readGarden();
	expect([g.entries, g.photos, g.trees.length]).toEqual([[], [], 1]);
});

test('an entry made offline is sent, although its photo was deleted again before that', async () => {
	online = false;
	await commit('c1', [put('trees', 'a', tree('T01'))]);
	await commit(
		'c2',
		[
			put('entries', 'e', entry('from the garden', 'a')),
			put('photos', 'p', { date: '2026-12-24', note: '', entry: 'e', createdAt: '' }),
		],
		[{ id: 'p', bytes: new ArrayBuffer(3), type: 'image/jpeg' }],
	);
	await commit('c3', [remove('photos', 'p')]);
	online = true;
	await sync();
	expect(await readQueue()).toEqual([]);
	expect((await readGarden()).entries).toHaveLength(1);
	expect(records.filter((r) => !r.deleted).map((r) => r.id)).toEqual(['a', 'e']);
});
