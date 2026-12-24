// What a tree is called in its property, and what goes with it when it is moved.

import { type DueJob, sameKind } from './due.ts';
import { type Garden, newId, type Op, put, tidyTreeId } from './model.ts';

/** Two IDs are the same however they were typed. */
const plain = (id: string) => tidyTreeId(id).toLowerCase();

/** Returns every ID that a tree has or ever had in a property. */
function usedTreeIds(trees: Garden['trees'], property: string): string[] {
	return trees
		.flatMap(({ data }) => [...(data.former ?? []), data])
		.filter((had) => had.property === property)
		.map((had) => plain(had.treeId));
}

/** Whether another tree than `id` has or ever had an ID in a property. */
export function isTaken(trees: Garden['trees'], id: string, property: string, treeId: string): boolean {
	return usedTreeIds(
		trees.filter((t) => t.id !== id),
		property,
	).includes(plain(treeId));
}

/** Returns the number in an ID that is made of a kind and a number. */
function numberIn(treeId: string, kind: string): number | undefined {
	const [, name, number] = /^(.+) (\d+)$/.exec(plain(treeId)) ?? [];
	return name === plain(kind) ? Number(number) : undefined;
}

/**
 * Suggests the ID of a tree of some kind in a property, such as "Coconut 4" after
 * "Coconut 3". A tree that has one already keeps it for as long as it fits.
 */
export function suggestTreeId(trees: Garden['trees'], id: string, property: string, kind: string): string {
	const old = trees.find((t) => t.id === id)?.data;
	const fits = old && (sameKind(old.kind, kind) || numberIn(old.treeId, old.kind) === undefined);
	if (fits && !isTaken(trees, id, property, old.treeId)) return old.treeId;
	if (!kind.trim()) return '';
	const numbers = usedTreeIds(trees, property).map((used) => numberIn(used, kind) ?? 0);
	return tidyTreeId(`${kind} ${Math.max(0, ...numbers) + 1}`);
}

/**
 * Makes a job of its own from every open job that a tree shares with others, so
 * that it goes with the tree. The jobs that are only for the tree go by themselves.
 */
export function splitJobs(jobs: Garden['jobs'], due: DueJob[], tree: string): Op[] {
	return jobs.flatMap(({ id, data }) => {
		const open = due.find((j) => j.key === id && j.trees.includes(tree));
		if (!open || data.trees.length < 2) return [];
		return [
			put('jobs', id, { ...data, trees: data.trees.filter((t) => t !== tree) }),
			put('jobs', newId(), { ...data, trees: [tree], date: open.date, after: '' }),
		];
	});
}
