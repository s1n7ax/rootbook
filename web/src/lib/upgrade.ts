// Turns records from before there were properties into today's. The server does
// the same in internal/store/upgrade.go, and both run testdata/upgrade-case.json.

import type { StoredRecord } from './db.ts';
import { type Former, firstProperty, type Property, tidyTreeId, type Tree } from './model.ts';

/** The property that everything from before goes to. */
export const newProperty: { id: string; data: Property } = {
	id: firstProperty,
	data: { name: 'Property 1', latitude: null, longitude: null },
};

type OldTree = { treeId: string; formerIds?: string[]; kind: string };

/** An old page that is still open may have loaded some of today's records already. */
const isNew = (r: StoredRecord) => 'property' in r.data;

/**
 * Returns what upgrades one record. It needs all of them, because a tree gets its
 * kind and a number as its ID, in the order of the old IDs. The settings turn into
 * two records, because their location now belongs to the property.
 */
export function upgrader(records: StoredRecord[]): (old: StoredRecord) => StoredRecord[] {
	const property = firstProperty;
	const ids = new Map<string, { treeId: string; former: Former[] }>();
	const allTrees = records.filter((r) => r.collection === 'trees');
	const taken = new Set(allTrees.filter(isNew).map((r) => (r.data as Tree).treeId.toLowerCase()));
	const trees = allTrees
		.filter((r) => !isNew(r))
		.map((r) => ({ id: r.id, ...(r.data as unknown as OldTree) }))
		// P9 comes before P10, and P99 before P100.
		.sort((a, b) => a.treeId.length - b.treeId.length || (a.treeId < b.treeId ? -1 : 1));
	for (const tree of trees) {
		let n = 1;
		const name = () => tidyTreeId(`${tree.kind} ${n}`);
		while (taken.has(name().toLowerCase())) n++;
		taken.add(name().toLowerCase());
		const former = [...(tree.formerIds ?? []), tree.treeId].map((treeId) => ({ property, treeId }));
		ids.set(tree.id, { treeId: name(), former });
	}

	return (record) => {
		if (isNew(record)) return [record];
		const { collection, id, data: old } = record;
		const make = (data: object) => ({ collection, id, data }) as StoredRecord;
		switch (collection) {
			case 'trees': {
				const { formerIds: _, ...rest } = old as unknown as OldTree;
				return [make({ ...rest, property, ...ids.get(id) })];
			}
			case 'entries':
			case 'purchases':
				return [make({ ...old, property })];
			case 'jobs':
				return [make({ ...old, property: (old as { trees: string[] }).trees.length > 0 ? '' : property })];
			case 'settings': {
				const { latitude = null, longitude = null, ...rest } = old as unknown as Partial<Property>;
				if (latitude === null || longitude === null) return [make(rest)];
				const data = { ...newProperty.data, latitude, longitude };
				return [make(rest), { collection: 'properties', id: property, data }];
			}
			default:
				return [make(old)];
		}
	};
}
