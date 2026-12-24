import { expect, test } from 'vitest';
import shared from '../../../testdata/due-cases.json';
import { dueJobs, rainyDays } from './due.ts';
import { emptyGarden, type Garden } from './model.ts';

for (const c of shared.cases) {
	test(c.name, () => {
		const garden = { ...emptyGarden(), ...(c.garden as unknown as Partial<Garden>) };
		expect(dueJobs(garden, c.today)).toEqual(c.jobs);
	});
}

test('rainy days', () => {
	const { forecast, today, mm, rainy } = shared.rain;
	expect(rainyDays(forecast, today, mm).map((r) => r.date)).toEqual(rainy);
});
