import { addProperty, addTree, device, expect, password, picture, save, sent, test } from './rig.ts';

test('only the password opens the app, and the device stays signed in', async ({ browser, rootbook }) => {
	const context = await browser.newContext({ baseURL: rootbook.url });
	let page = await context.newPage();
	await page.goto('/trees');
	await expect(page.getByRole('navigation')).toBeHidden();
	await page.getByLabel('Password').fill('a guess');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toHaveText('The password is wrong.');
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('heading', { name: 'Trees' })).toBeVisible();

	// A browser restart keeps only what has an end date.
	const state = await context.storageState({ indexedDB: true });
	expect(state.cookies.every((c) => c.expires > Date.now() / 1000 + 300 * 86_400)).toBe(true);
	await context.close();
	await rootbook.stop();
	await rootbook.start();
	page = await (await browser.newContext({ baseURL: rootbook.url, storageState: state })).newPage();
	await page.goto('/trees');
	await expect(page.getByRole('heading', { name: 'Trees' })).toBeVisible();
});

test('repeated wrong passwords are refused for a while', async ({ page, rootbook }) => {
	await page.goto(rootbook.url);
	for (let i = 0; i < 6; i++) {
		await page.getByLabel('Password').fill(`guess ${i}`);
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page.getByRole('alert')).toContainText(i < 5 ? 'wrong' : 'Try again in 1 minute');
	}
});

test('a tree ID is suggested, and never used twice', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await page.goto('/trees/new');
	await expect(page.getByLabel('Tree ID')).toHaveValue('Coconut 1');
	await addTree(page, 'Coconut 1');
	await page.goto('/trees/new');
	await expect(page.getByLabel('Tree ID')).toHaveValue('Coconut 2');
	await page.getByLabel('Tree ID').fill('coconut 1');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toContainText(
		'coconut 1 is already used, and an ID is never used twice',
	);
	await page.getByLabel('Tree ID').fill('Coconut 2');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.list li')).toHaveCount(2);

	// Each kind counts from 1, and the ID follows the kind when that is corrected.
	await page.goto('/trees/new');
	await page.getByLabel('Kind').fill('Mango');
	await expect(page.getByLabel('Tree ID')).toHaveValue('Mango 1');
	await page.goto('/trees');
	await page.getByRole('link', { name: 'Coconut 2' }).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Kind').fill('Mango');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mango 1');
	await expect(page.locator('dl')).toContainText(/Earlier ID\s*Coconut 2/);
	await page.goto('/trees/new');
	await page.getByLabel('Kind').fill('Coconut');
	await expect(page.getByLabel('Tree ID')).toHaveValue('Coconut 3');
});

test('one entry for two trees is on both pages, and once in the log', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	await addTree(page, 'Coconut 2');
	await page.goto('/log/new');
	await page.getByRole('button', { name: 'All' }).click();
	await page.getByLabel('Details').fill('Two buckets each');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Two buckets each')).toHaveCount(1);
	await expect(page.locator('.list li')).toHaveCount(1);
	for (const id of ['Coconut 1', 'Coconut 2']) {
		await page.goto('/trees');
		await page.getByRole('link', { name: id }).click();
		await expect(page.getByText('Two buckets each')).toHaveCount(1);
	}
	// It can be corrected and deleted.
	await page.getByRole('link', { name: 'Watering' }).click();
	await page.getByLabel('Details').fill('Three buckets each');
	await page.getByRole('button', { name: 'Save' }).click();
	await page.getByRole('link', { name: 'Log', exact: true }).click();
	await expect(page.getByText('Three buckets each')).toBeVisible();
	await page.getByRole('link', { name: 'Watering' }).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByText('Nothing is in the log yet.')).toBeVisible();
});

test('measurements and photos are on the tree page, the newest first', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1', '2026-09-08');
	for (const [date, height, leaves] of [
		['2026-09-10', '60', '4'],
		['2026-12-10', '82.5', '6'],
	] as const) {
		await page.goto('/log/new?action=Measured');
		await page.getByLabel('Coconut 1').check();
		await page.getByLabel('Date').fill(date);
		await page.getByLabel('Height').fill(height);
		await page.getByLabel('Leaves').fill(leaves);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('heading', { name: 'Event log' })).toBeVisible();
	}
	await page.goto('/trees');
	await page.getByRole('link', { name: 'Coconut 1' }).click();
	await expect(page.locator('tbody tr')).toHaveText([
		/10 Dec 2026\s*82.5 cm\s*6/,
		/10 Sept 2026\s*60 cm\s*4/,
	]);
	await page.locator('input[type=file]').setInputFiles(await picture(page));
	await page.getByRole('button', { name: /^Open: Photo of/ }).click();
	// It was made smaller on the device.
	await expect(page.locator('dialog img')).toHaveJSProperty('naturalWidth', 2560);
	await sent(page);

	// Signing out leaves nothing on the device, not even in the browser's own cache.
	const photo = (): Promise<number> =>
		page.evaluate(async () => {
			const open = indexedDB.open('rootbook');
			await new Promise((ok) => (open.onsuccess = ok));
			const keys = open.result.transaction('photos').objectStore('photos').getAllKeys();
			await new Promise((ok) => (keys.onsuccess = ok));
			const id = (window as { photo?: string }).photo ?? String(keys.result[0]);
			(window as { photo?: string }).photo = id;
			return (await fetch(`/api/photos/${id}`)).status;
		});
	await page.getByRole('link', { name: 'More' }).click();
	await page.getByRole('link', { name: 'Settings' }).click();
	expect(await photo()).toBe(200);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByLabel('Password')).toBeVisible();
	expect(await photo()).toBe(401);
	const { origins } = await page.context().storageState({ indexedDB: true });
	// Playwright's types leave this part of its answer out.
	type Kept = { indexedDB?: { stores: { name: string; records: unknown[] }[] }[] };
	const stores = (origins as Kept[]).flatMap((o) => o.indexedDB?.flatMap((db) => db.stores) ?? []);
	expect(stores.map((s) => [s.name, s.records.length])).toEqual([
		['meta', 0],
		['photos', 0],
		['queue', 0],
		['records', 0],
	]);
});

test('without a connection the app opens, and takes an entry with a photo', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill('Check the guard');
	await page.getByLabel('Date', { exact: true }).fill('2026-01-05');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Check the guard')).toBeVisible();
	await sent(page);
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload(); // from here the worker answers

	await rootbook.stop();
	await page.goto('/');
	await expect(page.getByText('Check the guard')).toBeVisible();
	await expect(page.getByText('Rootbook cannot be reached.')).toBeVisible();
	await page.goto('/trees');
	await expect(page.getByRole('link', { name: 'Coconut 1' })).toBeVisible();
	await page.goto('/log/new');
	await page.getByLabel('Coconut 1').check();
	await page.getByLabel('Details').fill('Written in the garden');
	await page.locator('input[type=file]').setInputFiles(await picture(page));
	await expect(page.getByAltText(/^New, taken/)).toBeVisible();
	await page.getByRole('button', { name: 'Save' }).click();
	const line = page.locator('.list li', { hasText: 'Written in the garden' });
	await expect(line).toContainText('Waiting to be sent');
	await page.reload();
	await expect(line).toContainText('Waiting to be sent');
	await expect(line.locator('img')).toHaveJSProperty('naturalWidth', 2560);

	await rootbook.start();
	await page.evaluate(() => dispatchEvent(new Event('online')));
	await expect(line).not.toContainText('Waiting to be sent');
	await page.reload();
	await expect(line).toHaveCount(1);

	const other = await device(browser, rootbook);
	await other.goto('/log');
	const same = other.locator('.list > li', { hasText: 'Written in the garden' });
	await expect(same).toHaveCount(1);
	await expect(same.locator('img')).toHaveCount(1);
	await expect(same.locator('img')).toHaveJSProperty('naturalWidth', 2560);
});

test('two devices that choose the same ID can sort it out', async ({ browser, rootbook }) => {
	const phone = await device(browser, rootbook);
	const computer = await device(browser, rootbook);
	await phone.evaluate(() => navigator.serviceWorker.ready);
	await phone.reload();
	await phone.route('**/api/**', (r) => r.abort());
	await phone.context().route('**/api/**', (r) => r.abort());
	await addTree(phone, 'Coconut 1');
	await addTree(computer, 'Coconut 1');
	await sent(computer);
	await phone.unroute('**/api/**');
	await phone.context().unroute('**/api/**');
	await phone.goto('/waiting');
	await expect(phone.locator('.error')).toContainText('Coconut 1 is already used');
	await phone.getByRole('link', { name: 'Correct it' }).click();
	await phone.getByLabel('Tree ID').fill('Coconut 2');
	await phone.getByRole('button', { name: 'Save' }).click();
	await expect(phone.getByLabel('Tree ID')).toBeHidden();
	await sent(phone);
	await computer.goto('/trees');
	await expect(computer.locator('.list li')).toHaveCount(2);
});

test('the fertilizer plan makes the jobs', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook, '2027-03-12T09:00:00+05:30');
	await addTree(page, 'Coconut 1', '2026-09-08');
	await page.goto('/plan');
	await expect(page.getByText('The plan is empty and needs filling in.')).toBeVisible();
	await page.goto('/');
	await expect(page.locator('.list li')).toHaveCount(0);

	await page.goto('/log/new?action=Fertilizer');
	await page.getByLabel('Coconut 1').check();
	await page.getByLabel('Date').fill('2026-09-08');
	await page.getByLabel('Which fertilizer').selectOption('A new fertilizer…');
	await page.getByLabel('Name').fill('Palm mix');
	await page.getByLabel('The amount is not known').check();
	await page.getByLabel('How it was applied').fill('Mixed into the soil');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Palm mix, amount not known')).toBeVisible();

	await page.goto('/plan/new');
	await page.getByLabel('Which fertilizer').selectOption('Palm mix');
	await page.getByLabel('How much per tree: unit').selectOption('g');
	await page.getByLabel('How much per tree', { exact: true }).fill('800');
	await page.getByLabel('From age').fill('6');
	await page.getByLabel('Every').fill('6');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Palm mix, 800 g per tree')).toBeVisible();

	await page.goto('/');
	const job = page.locator('.list li', { hasText: 'Palm mix, 800 g per tree' });
	await expect(job).toContainText('4 days late');
	await expect(job).toContainText('Mon 8 Mar');
	await expect(job).toContainText('The rain forecast is missing.');
	await expect(job).toContainText('Apply on wet soil, never on dry soil.');

	await job.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByLabel('Date')).toHaveValue('2027-03-12');
	await expect(page.getByLabel('How much per tree', { exact: true })).toHaveValue('800');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(job).toContainText('In 184 days');
	await expect(job).toContainText('Sun 12 Sept');
	await expect(job).not.toContainText('Rain');
	await page.goto('/log');
	await expect(page.getByRole('link', { name: 'Fertilizer' })).toHaveCount(2);

	// Postponing moves only the next date.
	await page.goto('/');
	await job.getByRole('button', { name: 'Postpone' }).click();
	await job.getByLabel('New date').fill('2027-09-20');
	await job.getByRole('button', { name: 'Save date' }).click();
	await expect(job).toContainText('Mon 20 Sept');

	// A dead tree has no jobs, and keeps its history.
	await page.goto('/trees');
	await page.getByRole('link', { name: 'Coconut 1' }).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Status').selectOption('dead');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: 'Fertilizer' })).toHaveCount(2);
	await page.goto('/');
	await expect(page.getByText('No job is waiting.')).toBeVisible();
});

test('a repeating job can be done one last time, and Back stays in the app', async ({
	browser,
	rootbook,
}) => {
	const page = await device(browser, rootbook, '2026-12-24T09:00:00+05:30');
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill('Water the young trees');
	await page.getByLabel('It repeats').check();
	await page.getByLabel('Next date').or(page.getByLabel('Date')).first().fill('2026-12-24');
	await page.getByRole('button', { name: 'Save' }).click();
	const job = page.locator('.list li', { hasText: 'Water the young trees' });
	await job.getByRole('link', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(job).toContainText('In 7 days');

	await page.goto('/log');
	await page.goto('/');
	await job.getByRole('link', { name: 'Water the young trees' }).click();
	await page.goBack();
	await job.getByRole('link', { name: 'Water the young trees' }).click();
	await page.reload();
	await page.getByRole('button', { name: 'Back' }).click();
	await job.getByRole('link', { name: 'Water the young trees' }).click();
	await page.getByLabel('It repeats').uncheck();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(job).toContainText('In 7 days');
	await expect(job).not.toContainText('Repeats');

	// A page that was opened first has nothing before it, also after the phone's own Back.
	await page.goto('/contacts');
	await page.getByRole('link', { name: 'Add contact' }).click();
	await page.goBack();
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.getByRole('heading', { name: 'More' })).toBeVisible();
});

test('a device that signs in again gets its reminders again', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await page.context().grantPermissions(['notifications']);
	// The push service is on the internet, so its answer is made up here.
	await page.addInitScript(() => {
		const subscription = { endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } };
		PushManager.prototype.getSubscription = async () =>
			({ toJSON: () => subscription }) as unknown as PushSubscription;
	});
	const told = () => page.waitForResponse('**/api/push/subscription');
	await Promise.all([told(), page.reload()]);
	await rootbook.stop();
	rootbook.password = 'another made-up password';
	await rootbook.start();
	await page.reload();
	await page.getByLabel('Password').fill(rootbook.password);
	const [answer] = await Promise.all([told(), page.getByRole('button', { name: 'Sign in' }).click()]);
	expect(answer.status()).toBe(204);
});

test('rainy days are named for a fertilizer job that is due', async ({ browser, rootbook }) => {
	const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
	const page = await device(browser, rootbook);
	for (const [title, action, date] of [
		['Compost for all', 'Fertilizer', day(5)],
		['Compost much later', 'Fertilizer', day(9)],
		['Look at the guard', 'Other', day(5)],
	] as const) {
		await page.goto('/jobs/new');
		await page.getByLabel('What has to be done').fill(title);
		await page.getByLabel('Action').selectOption(action);
		await page.getByLabel('Date').fill(date);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText(title)).toBeVisible();
	}
	const soon = page.locator('.list li', { hasText: 'Compost for all' });
	await expect(soon).toContainText('The rain forecast is missing.');
	await expect(soon).toContainText('Apply on wet soil, never on dry soil.');
	await expect(page.getByText('Apply on wet soil')).toHaveCount(1);

	rootbook.rain['1.23'] = [
		{ date: day(2), mm: 1 },
		{ date: day(3), mm: 12.4 },
	];
	await soon.getByRole('link', { name: 'Set the location' }).click();
	const place = async (latitude: string) => {
		await page.getByLabel('Latitude').fill(latitude);
		await page.getByLabel('Longitude').fill('2.345');
		await save(page);
	};
	await place('1.234');
	await sent(page);
	await page.goto('/');
	const name = (n: number) =>
		new Date(day(n))
			.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
			.replace(',', '');
	await expect(soon).toContainText(`Rain expected: ${name(3)} (12 mm)`);

	// Another property has its own rain.
	rootbook.rain['4.56'] = [{ date: day(4), mm: 20 }];
	await addProperty(page, 'Hill');
	await page.getByRole('link', { name: 'Hill' }).click();
	await place('4.56');
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill('Compost on the hill');
	await page.getByLabel('Property').selectOption('Hill');
	await page.getByLabel('Action').selectOption('Fertilizer');
	await page.getByLabel('Date').fill(day(5));
	await save(page);
	await sent(page);
	await page.goto('/');
	const hill = page.locator('.list li', { hasText: 'Compost on the hill' });
	await expect(hill).toContainText(`Rain expected: ${name(4)} (20 mm)`);
	await expect(hill).not.toContainText(name(3));
	await expect(soon).toContainText(`Rain expected: ${name(3)} (12 mm)`);
	await expect(soon).not.toContainText(name(4));
});

test('purchases add up, fill the materials and show in the log', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	await addTree(page, 'Coconut 2');
	await page.goto('/materials/new');
	await page.getByLabel('Name').fill('Dolomite');
	await page.getByLabel('It is a fertilizer').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Not counted yet')).toBeVisible();

	await page.goto('/purchases/new');
	await page.getByLabel('Item').fill('Dolomite');
	await page.getByLabel('Quantity').fill('2');
	await page.getByLabel('Unit', { exact: true }).fill('kg');
	await page.getByLabel('Unit price').fill('20.25');
	await expect(page.getByLabel('Total (LKR)')).toHaveValue('40.5');
	await page.getByLabel('Category').fill('YPM / dolomite');
	await page.getByLabel('Adds to material').selectOption('Dolomite');
	await page.getByLabel('How much of it in total', { exact: true }).fill('2');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.total')).toContainText('LKR 40.50');
	await page.goto('/materials');
	await expect(page.locator('.list li')).toContainText('2 kg');

	await page.goto('/log/new?action=Fertilizer&tree=');
	await page.getByRole('button', { name: 'All' }).click();
	await page.getByLabel('Which fertilizer').selectOption('Dolomite');
	await page.getByLabel('How much per tree: unit').selectOption('g');
	await page.getByLabel('How much per tree', { exact: true }).fill('500');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: 'Bought' })).toHaveCount(1);
	await page.goto('/materials');
	await expect(page.locator('.list li')).toContainText('1 kg');

	await page.getByRole('link', { name: 'Dolomite' }).click();
	await page.getByLabel('I counted it').check();
	await page.getByLabel('There is', { exact: true }).fill('0.7');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.list li')).toContainText('700 g');

	// A purchase without a known day still counts.
	await page.goto('/purchases/new');
	await page.getByLabel('Item').fill('Seedlings');
	await page.getByLabel('The date is not known').check();
	await page.getByLabel('Total (LKR)').fill('1,000');
	await page.getByLabel('Category').fill('Seedlings');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.total')).toContainText('LKR 1,040.50');
	await page.goto('/log');
	await expect(page.getByRole('heading', { name: 'Date not known' })).toBeVisible();
});

test('an export file fills an empty app', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	await page.goto('/contacts/new');
	await page.getByLabel('Name').fill('A made-up officer');
	await page.getByLabel('Phone number').fill('+94 11 000 0000');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: '+94 11 000 0000' })).toHaveAttribute(
		'href',
		'tel:+94110000000',
	);
	await sent(page);
	await page.goto('/settings');
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download export file' }).click();
	const file = await (await download).path();

	const { Rootbook } = await import('./rig.ts');
	const empty = new Rootbook();
	await empty.start();
	try {
		const other = await device(browser, empty);
		await other.goto('/settings');
		await other.locator('input[type=file]').setInputFiles(file);
		await expect(other.getByText('Loaded 3 records.')).toBeVisible();
		await other.goto('/trees');
		await expect(other.getByRole('link', { name: 'Coconut 1' })).toBeVisible();
	} finally {
		await empty.remove();
	}
});

test('every screen fits a phone', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1', '2026-09-08');
	const long = 'Averyveryveryveryveryveryverylongnamewithoutanyspaces ';
	await addProperty(page, long);
	await addTree(page, `${long.trim()} 1`, '2026-09-08', long.trim());
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill(long + long);
	await page.getByLabel('Date', { exact: true }).fill('2026-01-05');
	await page.getByLabel('Action').selectOption('Fertilizer');
	await page.getByLabel('It repeats').check();
	await save(page);
	await page.goto('/materials/new');
	await page.getByLabel('Name').fill(long);
	await page.getByLabel('Separately at each property').check();
	await save(page);
	await page.goto('/purchases/new');
	await page.getByLabel('Item').fill(long);
	await page.getByLabel('Total (LKR)').fill('99999999');
	await page.getByLabel('Category').fill(long);
	await save(page);
	await page.goto('/trees');
	const tree = (await page.getByRole('link', { name: 'Coconut 1' }).getAttribute('href'))!;
	const paths = [
		'/',
		'/trees',
		'/log',
		'/more',
		'/purchases',
		'/materials',
		'/plan',
		'/contacts',
		'/settings',
		'/properties',
	];
	const forms = ['/jobs/new', '/trees/new', '/log/new?action=Fertilizer', '/purchases/new', '/materials/new'];
	const more = [
		'/plan/new',
		'/contacts/new',
		'/properties/new',
		'/properties/first',
		'/waiting',
		tree,
		`${tree}/edit`,
		`/log/new?action=Measured&tree=${tree.slice(7)}`,
	];
	for (const path of [...paths, ...forms, ...more]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
	}
});

test('the app can be installed, and a tap on a reminder opens the due list', async ({
	browser,
	rootbook,
}) => {
	const page = await device(browser, rootbook);
	await page.context().grantPermissions(['notifications']);
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.goto('/more');
	const cdp = await page.context().newCDPSession(page);
	// Nothing but the test's private window keeps the browser from offering to install the app.
	const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
	expect(installabilityErrors.map((e) => e.errorId)).toEqual(['in-incognito']);
	const ids = new Promise<string>((ok) =>
		cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => {
			const ours = e.registrations.find((r) => r.scopeURL.startsWith(rootbook.url));
			if (ours) ok(ours.registrationId);
		}),
	);
	await cdp.send('ServiceWorker.enable');
	await cdp.send('ServiceWorker.deliverPushMessage', {
		origin: rootbook.url,
		registrationId: await ids,
		data: JSON.stringify({ title: '1 job to do', body: 'Water: today (Coconut 1)' }),
	});
	const shown = () =>
		page.evaluate(async () => {
			const all = await (await navigator.serviceWorker.ready).getNotifications();
			return all.map((n) => `${n.title}: ${n.body}`);
		});
	await expect.poll(shown).toEqual(['1 job to do: Water: today (Coconut 1)']);

	const worker = page.context().serviceWorkers()[0]!;
	await worker.evaluate(async () => {
		const scope = self as unknown as ServiceWorkerGlobalScope;
		const [notification] = await scope.registration.getNotifications();
		scope.dispatchEvent(new NotificationEvent('notificationclick', { notification: notification! }));
	});
	await expect(page).toHaveURL(rootbook.url + '/');
	expect(await shown()).toEqual([]);
});

test('each property has its own trees, jobs and log', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	for (const path of ['/', '/trees', '/log', '/trees/new', '/log/new', '/jobs/new', '/purchases/new']) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page.getByText('propert')).toHaveCount(0);
	}
	await addProperty(page, 'Hill');
	await addTree(page, 'Coconut 1', '', 'Hill');
	await addTree(page, 'Coconut 2', '', 'Home');
	await addTree(page, 'Coconut 2', '', 'Hill');
	for (const property of ['Home', 'Hill']) {
		await page.goto('/log/new');
		await page.getByLabel('Property').selectOption(property);
		await expect(page.getByRole('checkbox')).toHaveCount(2);
		await page.getByLabel('Coconut 1').check();
		await page.getByLabel('Details').fill(`Watered at ${property}`);
		await save(page);
		await page.goto('/jobs/new');
		await page.getByLabel('What has to be done').fill(`Weed at ${property}`);
		await page.getByLabel('Property').selectOption(property);
		await page.getByLabel('Coconut 1').check();
		await page.getByLabel('Date', { exact: true }).fill('2026-01-05');
		await save(page);
	}

	// With all of them shown, the name of the property is next to the tree ID.
	await expect(page.locator('.list li')).toHaveCount(2);
	await expect(page.locator('.list li', { hasText: 'Weed at Hill' })).toContainText(/Hill\s*Coconut 1/);
	await page.goto('/log');
	await expect(page.locator('.list li', { hasText: 'Watered at Home' })).toContainText(/Home\s*Coconut 1/);
	await page.goto('/trees');
	await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Hill', 'Home']);

	// The device remembers the choice, and says what is due elsewhere.
	await page.getByLabel('Show').selectOption('Home');
	await expect(page.locator('.list li')).toHaveCount(2);
	await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
	await page.reload();
	await expect(page.locator('.list li')).toHaveCount(2);
	await page.getByRole('link', { name: 'Log', exact: true }).click();
	await expect(page.locator('.list li')).toHaveText([/Watered at Home/]);
	await page.goto('/');
	await expect(page.locator('.list li')).toHaveText([/Weed at Home/]);
	await expect(page.getByText('1 job is due in Hill.')).toBeVisible();
	await page.getByRole('button', { name: 'Show all properties' }).click();
	await expect(page.locator('.list li')).toHaveCount(2);

	// Only an empty property can be deleted.
	await page.goto('/properties');
	await page.getByRole('link', { name: 'Hill' }).click();
	await expect(page.getByText('It can only be deleted while no tree')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete' })).toBeHidden();
});

test('a tree is moved with its history, photos and jobs', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'Coconut 1');
	await addTree(page, 'Coconut 2');
	await addProperty(page, 'Hill');
	await addTree(page, 'Coconut 1', '', 'Hill');
	await page.goto('/log/new');
	await page.getByLabel('Property').selectOption('Home');
	await page.getByLabel('Coconut 1').check();
	await page.getByLabel('Details').fill('From before');
	await page.locator('input[type=file]').setInputFiles(await picture(page));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('From before')).toBeVisible();
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill('Weed');
	await page.getByLabel('Property').selectOption('Home');
	await page.getByRole('button', { name: 'All' }).click();
	await page.getByLabel('Date', { exact: true }).fill('2026-01-05');
	await save(page);

	await page.goto('/trees');
	await page.locator('section', { hasText: 'Home' }).getByRole('link', { name: 'Coconut 1' }).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Property').selectOption('Hill');
	await expect(page.getByText('Coconut 1 was already used there')).toBeVisible();
	await expect(page.getByLabel('Tree ID')).toHaveValue('Coconut 2');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('dl')).toContainText(/Property\s*Hill\s*Earlier ID\s*Coconut 1 \(Home\)/);
	await expect(page.getByText('From before')).toBeVisible();
	await expect(page.getByRole('button', { name: /^Open: Photo of/ })).toHaveCount(2); // its own strip, and the log's
	await expect(page.getByRole('link', { name: 'Weed' })).toHaveCount(1);

	await page.goto('/');
	const jobs = page.locator('.list li', { hasText: 'Weed' });
	await expect(jobs).toHaveCount(2);
	await expect(jobs.filter({ hasText: 'Home' })).toContainText('Coconut 2');
	await expect(jobs.filter({ hasText: 'Hill' })).toContainText('Coconut 2');
	await page.goto('/log');
	await page.getByLabel('Show').selectOption('Home');
	await expect(page.getByText('Nothing is in the log of this property yet.')).toBeVisible();
	await page.getByLabel('Show').selectOption('Hill');
	await expect(page.getByText('From before')).toBeVisible();
	await sent(page); // the server took all of it
});

test('each property has its own costs, and its own materials where they are kept apart', async ({
	browser,
	rootbook,
}) => {
	const page = await device(browser, rootbook);
	await addProperty(page, 'Hill');
	await addTree(page, 'Coconut 1', '', 'Home');
	for (const [name, where] of [
		['Compost', 'In one place, for all properties'],
		['Dolomite', 'Separately at each property'],
	] as const) {
		await page.goto('/materials/new');
		await page.getByLabel('Name').fill(name);
		await page.getByLabel('It is a fertilizer').check();
		await page.getByLabel(where).check();
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText(name)).toBeVisible();
	}
	for (const [material, property, total] of [
		['Dolomite', 'Home', '100'],
		['Compost', 'Hill', '30'],
		['', 'All properties', '7'],
	] as const) {
		await page.goto('/purchases/new');
		await page.getByLabel('For property').selectOption(property);
		await page.getByLabel('Item').fill(material || 'Rope');
		await page.getByLabel('Total (LKR)').fill(total);
		await page.getByLabel('Category').fill(material || 'Tools');
		if (material) {
			await page.getByLabel('Adds to material').selectOption(material);
			await page.getByLabel('How much of it in total', { exact: true }).fill('2');
		}
		if (material === 'Dolomite') await expect(page.getByLabel('Kept at')).toHaveValue('first');
		else await expect(page.getByLabel('Kept at')).toHaveCount(0);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.locator('.total')).toBeVisible();
	}
	await expect(page.locator('.total')).toContainText('LKR 137');
	await expect(page.locator('.totals').nth(1).locator('li')).toHaveText([
		/Hill\s*LKR 30/,
		/Home\s*LKR 100/,
		/For all properties\s*LKR 7/,
	]);
	await page.getByLabel('Show').selectOption('Hill');
	await expect(page.locator('.total')).toContainText('LKR 30');
	await expect(page.locator('.list li')).toHaveCount(1);

	for (const material of ['Dolomite', 'Compost']) {
		await page.goto('/log/new?action=Fertilizer');
		await page.getByLabel('Property').selectOption('Home');
		await page.getByLabel('Coconut 1').check();
		await page.getByLabel('Which fertilizer').selectOption(material);
		await page.getByLabel('How much per tree: unit').selectOption('g');
		await page.getByLabel('How much per tree', { exact: true }).fill('500');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('heading', { name: 'Event log' })).toBeVisible();
	}
	await page.goto('/materials');
	const compost = page.locator('.list li', { hasText: 'Compost' });
	const dolomite = page.locator('.list li', { hasText: 'Dolomite' });
	await expect(compost).toHaveText(/Compost\s*1.5 kg/);
	await expect(dolomite).toHaveText(/Dolomite\s*Hill\s*Not counted yet\s*Home\s*1.5 kg/);

	// It is counted at one property, and starts again when it is kept somewhere else.
	await dolomite.getByRole('link').click();
	await page.getByLabel('I counted it').check();
	await page.getByLabel('In property').selectOption('Hill');
	await page.getByLabel('There is', { exact: true }).fill('3');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(dolomite).toHaveText(/Dolomite\s*Hill\s*3 kg\s*Counted on .*Home\s*1.5 kg/);
	await dolomite.getByRole('link').click();
	await page.getByLabel('In one place, for all properties').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(dolomite).toHaveText(/^\s*Dolomite\s*Not counted yet\s*$/);
	await sent(page);
});

test('a material that is kept separately is always taken from a property', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	// A page that is opened at once waits for the first copy.
	await page.route('**/api/sync', async (route) => {
		await new Promise((done) => setTimeout(done, 1_000));
		await route.continue();
	});
	await page.goto('/properties/first');
	await expect(page.getByText('Everything is being loaded to this device.')).toBeVisible();
	await expect(page.getByLabel('Name')).toHaveValue('Property 1');
	await page.unroute('**/api/sync');
	await addProperty(page, 'Property 3');
	await page.goto('/properties/new');
	await expect(page.getByLabel('Name')).toHaveValue('Property 4');

	await page.goto('/materials/new');
	await page.getByLabel('Name').fill('Straw');
	await page.getByLabel('Separately at each property').check();
	await save(page);
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill('Fill the compost bin');
	await page.getByLabel('Property').selectOption('No property');
	await save(page);

	await page.getByRole('link', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Add a material that was used' }).click();
	await page.getByLabel('Material used').selectOption('Straw');
	await page.getByLabel('How much per tree', { exact: true }).fill('300');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toContainText('Each property has its own Straw.');
	await page.getByLabel('Property').selectOption('Home');
	await save(page);
	await page.goto('/materials');
	await expect(page.locator('.list li')).toHaveText(/Straw\s*Home\s*-300 kg.*Property 3\s*Not counted yet/);
});
