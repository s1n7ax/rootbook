import { describe, expect, test } from 'vitest';
import type { DueJob } from './due.ts';
import type { Item, Job, Tree } from './model.ts';
import { isTaken, splitJobs, suggestTreeId } from './trees.ts';

const tree = (id: string, property: string, treeId: string, former: Tree['former'] = []) =>
	({ id, data: { property, treeId, former, kind: treeId.replace(/ \d+$/, '') } }) as Item<Tree>;

describe('the suggested ID', () => {
	const trees = [
		...Array.from({ length: 10 }, (_, i) => tree(`h${i + 1}`, 'home', `Coconut ${i + 1}`)),
		tree('m', 'home', 'King coconut 7'),
		tree('x', 'hill', 'Coconut 1', [{ property: 'home', treeId: 'Coconut 12' }]),
	];

	test('each property counts its own trees, each kind from 1', () => {
		expect(suggestTreeId(trees, '', 'hill', 'Coconut')).toBe('Coconut 2');
		expect(suggestTreeId(trees, '', 'new', 'Coconut')).toBe('Coconut 1');
		expect(suggestTreeId(trees, '', 'home', ' Mango ')).toBe('Mango 1');
		expect(suggestTreeId(trees, '', 'home', 'king Coconut')).toBe('king Coconut 8');
		expect(suggestTreeId(trees, '', 'home', '')).toBe('');
	});
	test('an ID that a tree took along when it was moved is not used again', () => {
		expect(suggestTreeId(trees, '', 'home', 'coconut')).toBe('coconut 13');
		expect(isTaken(trees, '', 'home', ' COCONUT  12')).toBe(true);
		expect(isTaken(trees, 'x', 'home', 'Coconut 12')).toBe(false);
	});
	test('a tree keeps its ID when it is moved, unless it was used there', () => {
		expect(suggestTreeId(trees, 'h2', 'hill', 'Coconut')).toBe('Coconut 2');
		expect(suggestTreeId(trees, 'h1', 'hill', 'Coconut')).toBe('Coconut 2');
	});
	test('it follows the kind when that is corrected, but not when the owner made it up', () => {
		expect(suggestTreeId(trees, 'h2', 'home', 'Mango')).toBe('Mango 1');
		const own = [{ id: 'g', data: { property: 'home', treeId: 'Gate', kind: 'Mango' } as Tree }];
		expect(suggestTreeId(own, 'g', 'home', 'Coconut')).toBe('Gate');
	});
});

test('a shared job is split when one of its trees is moved', () => {
	const job = (trees: string[]) =>
		({ title: 'Water', trees, date: '2026-12-01', after: '2026-12-01' }) as Job;
	const jobs = [
		{ id: 'shared', data: job(['a', 'b']) },
		{ id: 'own', data: job(['a']) },
		{ id: 'other', data: job(['b', 'c']) },
		{ id: 'finished', data: job(['a', 'b']) },
	];
	const due = jobs
		.slice(0, 3)
		.map(({ id, data }) => ({ key: id, trees: data.trees, date: '2026-12-08' }) as DueJob);
	const ops = splitJobs(jobs, due, 'a');
	expect(ops).toHaveLength(2);
	expect(ops[0]).toMatchObject({
		id: 'shared',
		data: { trees: ['b'], date: '2026-12-01', after: '2026-12-01' },
	});
	expect(ops[1]!.data).toMatchObject({ title: 'Water', trees: ['a'], date: '2026-12-08', after: '' });
});
