import type { Garden, Unit } from './model.ts';

/** The units an amount can be typed in, with their size in the stored unit. */
export const inputUnits: Record<Unit, { label: string; size: number }[]> = {
	g: [
		{ label: 'g', size: 1 },
		{ label: 'kg', size: 1000 },
	],
	ml: [
		{ label: 'ml', size: 1 },
		{ label: 'l', size: 1000 },
	],
	ft: [{ label: 'ft', size: 1 }],
	m: [{ label: 'm', size: 1 }],
	piece: [{ label: 'pieces', size: 1 }],
	lot: [{ label: 'lots', size: 1 }],
};

export const unitNames: Record<Unit, string> = {
	g: 'Weight (g, kg)',
	ml: 'Volume (ml, l)',
	ft: 'Length in feet',
	m: 'Length in metres',
	piece: 'Pieces',
	lot: 'Lots',
};

/** Rounds away what binary fractions add, such as 0.1 + 0.2. */
function tidy(n: number): number {
	return Math.round(n * 1000) / 1000;
}

const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });

/** Writes an amount with its unit, such as "1.5 kg". */
export function showAmount(n: number, unit: Unit): string {
	const units = inputUnits[unit];
	const large = units[1];
	if (large && Math.abs(n) >= large.size) return `${number.format(n / large.size)} ${large.label}`;
	const label = Math.abs(n) === 1 && units.length === 1 ? units[0]!.label.replace(/s$/, '') : units[0]!.label;
	return `${number.format(n)} ${label}`;
}

/** Reads a typed number, or returns null when it is not one. */
export function readNumber(text: string): number | null {
	const clean = text.replace(/[,\s]/g, '');
	return /^\d*\.?\d+$|^\d+\.$/.test(clean) ? Number(clean) : null;
}

/** Writes cents as rupees, such as "LKR 12,300" or "LKR 123.50". */
export function showMoney(cents: number): string {
	const digits = cents % 100 === 0 ? 0 : 2;
	return `LKR ${(cents / 100).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** What is left of a material. `left` is null when nobody knows. */
export type InHand = { left: number | null; countedOn: string };

/**
 * Works out what is left of a material: its last count, plus later purchases,
 * minus later uses. Without a count it starts at nothing. It is not known when
 * the last count says so, or when a later use has no known amount.
 *
 * A material that is kept separately has its own amount at each property. For any
 * other one, `property` does not matter.
 */
export function inHand(
	g: Pick<Garden, 'counts' | 'purchases' | 'entries'>,
	{ id: material, separate = false }: { id: string; separate?: boolean },
	property = '',
): InHand {
	const place = separate ? property : '';
	const isHere = (where: string | undefined) => !separate || where === place;
	const later = (a: { date: string; createdAt: string }, b: { date: string; createdAt: string }) =>
		a.date === b.date ? Date.parse(a.createdAt) > Date.parse(b.createdAt) : a.date > b.date;
	const count = g.counts
		.map((c) => c.data)
		.filter((c) => c.material === material && (c.property ?? '') === place)
		.reduce<(typeof g.counts)[0]['data'] | undefined>(
			(last, c) => (last && later(last, c) ? last : c),
			undefined,
		);
	const counts = (x: { date: string; createdAt: string }) => !count || later(x, count);

	let left: number | null = count ? count.amount : 0;
	let touched = count !== undefined;
	const take = (n: number | null) => {
		touched = true;
		left = left === null || n === null ? null : tidy(left + n);
	};
	for (const { data } of g.purchases)
		if (data.material === material && isHere(data.keptAt) && counts(data)) take(data.materialAmount);
	for (const { data } of g.entries)
		if (isHere(data.property) && counts(data))
			for (const use of data.uses ?? [])
				if (use.material === material)
					take(use.perTree === null ? null : -use.perTree * Math.max(1, data.trees.length));
	return { left: touched ? left : null, countedOn: count?.date ?? '' };
}
