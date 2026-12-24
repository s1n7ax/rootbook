import type { Garden, Item, Purchase, Entry } from './model.ts';

/** One line of the event log. A purchase is one by itself, as Bought. */
export type LogLine =
	| { kind: 'entry'; id: string; date: string; createdAt: string; trees: string[]; data: Entry }
	| { kind: 'purchase'; id: string; date: string; createdAt: string; trees: string[]; data: Purchase };

type Dated = { date: string; createdAt: string };

/** Sorts by date, the newest first, and what has no date last. */
export function newestFirst(a: Dated, b: Dated): number {
	if (a.date !== b.date) return a.date > b.date ? -1 : 1;
	return a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0;
}

/** Returns the event log, the newest line first. */
export function eventLog(g: Pick<Garden, 'entries' | 'purchases'>): LogLine[] {
	const line = <K, T extends Dated & { trees: string[] }>(kind: K, { id, data }: Item<T>) => ({
		kind,
		id,
		date: data.date,
		createdAt: data.createdAt,
		trees: data.trees,
		data,
	});
	return [
		...g.entries.map((e) => line('entry' as const, e)),
		...g.purchases.map((p) => line('purchase' as const, p)),
	].sort(newestFirst);
}

/** Returns one tree's photos: its own, and those of the log lines about it. */
export function photosOf(g: Pick<Garden, 'entries' | 'photos'>, tree: string) {
	const entries = new Set(g.entries.filter((e) => e.data.trees.includes(tree)).map((e) => e.id));
	return g.photos
		.filter((p) => p.data.tree === tree || (p.data.entry !== undefined && entries.has(p.data.entry)))
		.sort((a, b) => newestFirst(a.data, b.data));
}
