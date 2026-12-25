// Works out which jobs are due when. The server has the same rules in
// internal/due/due.go, and both run the cases in testdata/due-cases.json.

import { add, addDays, addMonths, daysBetween } from './dates.ts';
import type { Garden, Item, PlanRow, Postponement } from './model.ts';

/** How many days before its date the rain forecast matters for a fertilizer job. */
const fertilizerNotice = 7;
/** How many coming days are searched for rain. */
export const rainDays = 10;

/** A job that still has to be done, from the owner's list or the fertilizer plan. */
export type DueJob = {
	key: string;
	title: string;
	/** Empty when the job has no date. */
	date: string;
	/** Empty when the job is for no property. */
	property: string;
	trees: string[];
	fertilizer: boolean;
	/** Only for a job from the fertilizer plan. */
	material: string;
	amount: number;
};

type Sources = Pick<Garden, 'trees' | 'entries' | 'jobs' | 'plan' | 'postponements' | 'materials'>;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const later = (a: string | undefined, b: string) => (a !== undefined && a > b ? a : b);

/** Returns the open jobs, the earliest first and those without a date last. */
export function dueJobs(g: Sources, today: string): DueJob[] {
	return [...ownJobs(g), ...planJobs(g, today)].sort(
		(a, b) =>
			compare(a.date || '9999-99-99', b.date || '9999-99-99') ||
			compare(a.title, b.title) ||
			compare(a.key, b.key),
	);
}

/** Returns the day each of the owner's jobs was last done. */
export function lastDone(entries: Garden['entries']): Map<string, string> {
	const last = new Map<string, string>();
	for (const { data } of entries) if (data.job) last.set(data.job, later(last.get(data.job), data.date));
	return last;
}

function ownJobs(g: Sources): DueJob[] {
	const dead = new Set(g.trees.filter((t) => t.data.status === 'dead').map((t) => t.id));
	const propertyOf = new Map(g.trees.map((t) => [t.id, t.data.property]));
	const done = lastDone(g.entries);
	const jobs: DueJob[] = [];
	for (const { id, data } of g.jobs) {
		const trees = data.trees.filter((t) => !dead.has(t));
		if (data.trees.length > 0 && trees.length === 0) continue;
		let date = data.date;
		const last = done.get(id);
		if (last && last !== data.after) {
			if (!data.every) continue;
			date = add(last, data.every);
		}
		const property = trees[0] ? (propertyOf.get(trees[0]) ?? '') : data.property;
		const fertilizer = data.action === 'Fertilizer';
		jobs.push({ key: id, title: data.title, date, property, trees, fertilizer, material: '', amount: 0 });
	}
	return jobs;
}

const treeMaterial = (tree: string, material: string) => `${tree}:${material}`;

/** Returns the day each tree last got each fertilizer, by "tree:material". */
export function lastFertilized(entries: Garden['entries']): Map<string, string> {
	const last = new Map<string, string>();
	for (const { data } of entries) {
		if (data.action !== 'Fertilizer') continue;
		for (const tree of data.trees)
			for (const use of data.uses ?? []) {
				const k = treeMaterial(tree, use.material);
				last.set(k, later(last.get(k), data.date));
			}
	}
	return last;
}

function planJobs(g: Sources, today: string): DueJob[] {
	const names = new Map(g.materials.map((m) => [m.id, m.data.name]));
	const got = lastFertilized(g.entries);
	const postponed = new Map<string, Postponement>(
		g.postponements.map((p) => [treeMaterial(p.data.tree, p.data.material), p.data]),
	);
	const jobs = new Map<string, DueJob>();
	const trees = g.trees
		.filter((t) => t.data.status !== 'dead' && t.data.plantedDate)
		.sort((a, b) => compare(a.data.treeId, b.data.treeId));
	for (const { id, data: tree } of trees) {
		const forKind = g.plan.filter((r) => sameKind(r.data.kind, tree.kind));
		for (const material of new Set(forKind.map((r) => r.data.material))) {
			const rows = forKind
				.filter((r) => r.data.material === material)
				.sort((a, b) => a.data.fromMonths - b.data.fromMonths || compare(a.id, b.id));
			const last = got.get(treeMaterial(id, material)) ?? '';
			const next = nextFertilizer(rows, tree.plantedDate, last, today);
			if (!next) continue;
			let { row, date } = next;
			const p = postponed.get(treeMaterial(id, material));
			if (p && p.after === last) {
				date = p.date;
				row = rowOn(rows, tree.plantedDate, date) ?? row;
			}
			// Trees of one property that get the same amount on the same day are one job.
			const key = `${row.id}:${date}:${tree.property}`;
			const job = jobs.get(key);
			if (job) job.trees.push(id);
			else
				jobs.set(key, {
					key,
					title: names.get(material) ?? '',
					date,
					property: tree.property,
					trees: [id],
					fertilizer: true,
					material,
					amount: row.data.amount,
				});
		}
	}
	return [...jobs.values()];
}

export function sameKind(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Returns the plan row that is next for a tree, and its date: the last
 * application plus the row's interval, and never before the row's starting age.
 * A row is passed over once the tree has grown out of it.
 */
function nextFertilizer(rows: Item<PlanRow>[], planted: string, last: string, today: string) {
	let best: { row: Item<PlanRow>; date: string } | undefined;
	for (const row of rows) {
		let date = addMonths(planted, row.data.fromMonths);
		if (last) date = later(date, add(last, row.data.every));
		if (row.data.untilMonths !== null) {
			const end = addMonths(planted, row.data.untilMonths);
			if (date >= end || today >= end) continue;
		}
		if (!best || date < best.date) best = { row, date };
	}
	return best;
}

/** Returns the plan row for the tree's age on a date. */
function rowOn(rows: Item<PlanRow>[], planted: string, date: string) {
	return rows.find(
		({ data }) =>
			date >= addMonths(planted, data.fromMonths) &&
			(data.untilMonths === null || date < addMonths(planted, data.untilMonths)),
	);
}

/** Whether it is a fertilizer job that is due within a week, or overdue. */
export function needsRain(job: DueJob, today: string): boolean {
	return job.fertilizer && job.date !== '' && daysBetween(today, job.date) <= fertilizerNotice;
}

export type Rain = { date: string; mm: number };

/** Returns the coming days, today included, with at least `mm` of rain. */
export function rainyDays(forecast: Rain[], today: string, mm: number): Rain[] {
	const end = addDays(today, rainDays);
	return forecast.filter((r) => r.date >= today && r.date < end && r.mm >= mm);
}
