import { describe, expect, test } from 'vitest';
import { inHand, readNumber, showAmount, showMoney } from './amounts.ts';
import type { Count, Entry, Purchase } from './model.ts';

const at = (hour: number) => `2026-12-24T${String(hour).padStart(2, '0')}:00:00Z`;
let n = 0;
const item = <T>(data: T) => ({ id: String(n++), data });
const bought = (amount: number, date: string, hour = 8) =>
	item({ date, material: 'm', materialAmount: amount, createdAt: at(hour) } as Purchase);
const used = (perTree: number | null, trees: number, date: string, hour = 9) =>
	item({
		date,
		trees: Array.from({ length: trees }, (_, i) => String(i)),
		uses: [{ material: 'm', perTree }],
		createdAt: at(hour),
	} as Entry);
const counted = (amount: number | null, date: string, hour = 10) =>
	item({ date, material: 'm', amount, createdAt: at(hour) } as Count);

describe('what is left of a material', () => {
	const left = (g: Partial<Parameters<typeof inHand>[0]>) =>
		inHand({ counts: [], purchases: [], entries: [], ...g }, { id: 'm' }).left;

	test('2 kg bought and 500 g used on each of 2 trees leaves 1 kg', () => {
		expect(left({ purchases: [bought(2000, '2026-12-01')], entries: [used(500, 2, '2026-12-02')] })).toBe(
			1000,
		);
	});
	test('a count replaces the calculated amount from that day on', () => {
		const purchases = [bought(2000, '2026-12-01'), bought(100, '2026-12-12')];
		const entries = [used(500, 2, '2026-12-02'), used(50, 1, '2026-12-11')];
		expect(left({ purchases, entries, counts: [counted(700, '2026-12-10')] })).toBe(750);
	});
	test('on the day of the count, only what was typed after it is added', () => {
		const purchases = [bought(2000, '2026-12-10', 8), bought(100, '2026-12-10', 12)];
		expect(left({ purchases, counts: [counted(700, '2026-12-10', 10)] })).toBe(800);
	});
	test('the latest count wins, in whatever order they were typed', () => {
		expect(left({ counts: [counted(5, '2026-12-11', 8), counted(9, '2026-12-10', 12)] })).toBe(5);
	});
	test('it is not known after a use without a known amount, until the next count', () => {
		const purchases = [bought(2000, '2026-12-01')];
		const entries = [used(null, 2, '2026-12-02')];
		expect(left({ purchases, entries })).toBeNull();
		expect(left({ purchases, entries, counts: [counted(300, '2026-12-03')] })).toBe(300);
	});
	test('it is not known before anything was bought, or when a count says so', () => {
		expect(left({})).toBeNull();
		expect(left({ purchases: [bought(1, '2026-12-01')], counts: [counted(null, '2026-12-03')] })).toBeNull();
	});
	test('a material that is kept separately has its own amount at each property', () => {
		const at = <T extends object>(property: string, { id, data }: { id: string; data: T }) => ({
			id,
			data: { ...data, property, keptAt: property },
		});
		const g = {
			purchases: [at('home', bought(2000, '2026-12-02'))],
			entries: [at('home', used(500, 1, '2026-12-03'))],
			counts: [at('hill', counted(100, '2026-12-01')), counted(9, '2026-12-01')],
		};
		const left = (separate: boolean, property: string) => inHand(g, { id: 'm', separate }, property).left;
		expect(left(true, 'home')).toBe(1500);
		expect(left(true, 'hill')).toBe(100);
		expect(left(true, 'new')).toBeNull();
		// In one place, the work at every property takes from the same amount.
		expect(left(false, 'hill')).toBe(1509);
	});
	test('it can go below zero, which shows that a purchase was forgotten', () => {
		expect(left({ entries: [used(500, 1, '2026-12-02')] })).toBe(-500);
	});
});

test('amounts', () => {
	expect(showAmount(800, 'g')).toBe('800 g');
	expect(showAmount(1500, 'g')).toBe('1.5 kg');
	expect(showAmount(-2500, 'ml')).toBe('-2.5 l');
	expect(showAmount(1, 'lot')).toBe('1 lot');
	expect(showAmount(300, 'piece')).toBe('300 pieces');
	expect(showAmount(200, 'ft')).toBe('200 ft');
});

test('typed numbers', () => {
	expect(readNumber('1,234.50')).toBe(1234.5);
	expect(readNumber(' 12 300 ')).toBe(12300);
	expect(readNumber('.5')).toBe(0.5);
	for (const bad of ['', '-1', 'about 300', '1.2.3']) expect(readNumber(bad)).toBeNull();
});

test('money', () => {
	expect(showMoney(1_230_000)).toBe('LKR 12,300');
	expect(showMoney(12_350)).toBe('LKR 123.50');
});
