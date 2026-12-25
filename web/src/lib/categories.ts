import type { Item, Purchase } from './model.ts';

/** The categories offered for a purchase. The owner can type another one. */
export const categories = [
	'Seedlings',
	'Land / hole digging',
	'Organic fertilizer',
	'YPM / dolomite',
	'Coconut husks',
	'Water / irrigation',
	'Tools',
	'Transport',
	'Labour',
	'Other',
];

/** Returns the total of each category that has purchases, the known ones first. */
export function categoryTotals(purchases: Item<Purchase>[]): { category: string; cents: number }[] {
	const totals = new Map<string, number>();
	for (const { data } of purchases)
		totals.set(data.category, (totals.get(data.category) ?? 0) + data.totalCents);
	const place = (c: string) => (categories.includes(c) ? categories.indexOf(c) : categories.length);
	return [...totals]
		.map(([category, cents]) => ({ category, cents }))
		.sort((a, b) => place(a.category) - place(b.category) || a.category.localeCompare(b.category));
}
