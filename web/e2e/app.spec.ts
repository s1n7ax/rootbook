import { addTree, device, expect, password, picture, sent, test } from './rig.ts';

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
	await expect(page.getByLabel('Tree ID')).toHaveValue('P01');
	await addTree(page, 'P01');
	await page.goto('/trees/new');
	await expect(page.getByLabel('Tree ID')).toHaveValue('P02');
	await page.getByLabel('Tree ID').fill('p01');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toContainText('P01 is already used');
	await page.getByLabel('Tree ID').fill('P02');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.locator('.list li')).toHaveCount(2);
});

test('one entry for two trees is on both pages, and once in the log', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'P01');
	await addTree(page, 'P02');
	await page.goto('/log/new');
	await page.getByRole('button', { name: 'All' }).click();
	await page.getByLabel('Details').fill('Two buckets each');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Two buckets each')).toHaveCount(1);
	await expect(page.locator('.list li')).toHaveCount(1);
	for (const id of ['P01', 'P02']) {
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
	await addTree(page, 'P01', '2026-09-08');
	for (const [date, height, leaves] of [
		['2026-09-10', '60', '4'],
		['2026-12-10', '82.5', '6'],
	] as const) {
		await page.goto('/log/new?action=Measured');
		await page.getByLabel('P01').check();
		await page.getByLabel('Date').fill(date);
		await page.getByLabel('Height').fill(height);
		await page.getByLabel('Leaves').fill(leaves);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('heading', { name: 'Event log' })).toBeVisible();
	}
	await page.goto('/trees');
	await page.getByRole('link', { name: 'P01' }).click();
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
	await addTree(page, 'P01');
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
	await expect(page.getByRole('link', { name: 'P01' })).toBeVisible();
	await page.goto('/log/new');
	await page.getByLabel('P01').check();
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
	await addTree(phone, 'P01');
	await addTree(computer, 'P01');
	await sent(computer);
	await phone.unroute('**/api/**');
	await phone.context().unroute('**/api/**');
	await phone.goto('/waiting');
	await expect(phone.locator('.error')).toContainText('P01 is already used');
	await phone.getByRole('link', { name: 'Correct it' }).click();
	await phone.getByLabel('Tree ID').fill('P02');
	await phone.getByRole('button', { name: 'Save' }).click();
	await expect(phone.getByLabel('Tree ID')).toBeHidden();
	await sent(phone);
	await computer.goto('/trees');
	await expect(computer.locator('.list li')).toHaveCount(2);
});

test('the fertilizer plan makes the jobs', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook, '2027-03-12T09:00:00+05:30');
	await addTree(page, 'P01', '2026-09-08');
	await page.goto('/plan');
	await expect(page.getByText('The plan is empty and needs filling in.')).toBeVisible();
	await page.goto('/');
	await expect(page.locator('.list li')).toHaveCount(0);

	await page.goto('/log/new?action=Fertilizer');
	await page.getByLabel('P01').check();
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
	await page.getByRole('link', { name: 'P01' }).click();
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

	const wet = day(3);
	rootbook.rain = [
		{ date: day(2), mm: 1 },
		{ date: wet, mm: 12.4 },
	];
	await page.goto('/settings');
	await page.getByLabel('Latitude').fill('1.234');
	await page.getByLabel('Longitude').fill('2.345');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved.')).toBeVisible();
	await sent(page);
	await page.goto('/');
	const name = new Date(wet).toLocaleDateString('en-GB', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC',
	});
	await expect(soon).toContainText(`Rain expected: ${name.replace(',', '')} (12 mm)`);
});

test('purchases add up, fill the materials and show in the log', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'P01');
	await addTree(page, 'P02');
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
	await addTree(page, 'P01');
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
		await expect(other.getByText('Loaded 2 records.')).toBeVisible();
		await other.goto('/trees');
		await expect(other.getByRole('link', { name: 'P01' })).toBeVisible();
	} finally {
		await empty.remove();
	}
});

test('every screen fits a phone', async ({ browser, rootbook }) => {
	const page = await device(browser, rootbook);
	await addTree(page, 'P01', '2026-09-08');
	const long = 'Averyveryveryveryveryveryverylongnamewithoutanyspaces ';
	await page.goto('/jobs/new');
	await page.getByLabel('What has to be done').fill(long + long);
	await page.getByLabel('Date', { exact: true }).fill('2026-01-05');
	await page.getByLabel('Action').selectOption('Fertilizer');
	await page.getByLabel('It repeats').check();
	await page.getByRole('button', { name: 'Save' }).click();
	await page.goto('/materials/new');
	await page.getByLabel('Name').fill(long);
	await page.getByRole('button', { name: 'Save' }).click();
	await page.goto('/purchases/new');
	await page.getByLabel('Item').fill(long);
	await page.getByLabel('Total (LKR)').fill('99999999');
	await page.getByLabel('Category').fill(long);
	await page.getByRole('button', { name: 'Save' }).click();
	await page.goto('/trees');
	const tree = (await page.getByRole('link', { name: 'P01' }).getAttribute('href'))!;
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
	];
	const forms = ['/jobs/new', '/trees/new', '/log/new?action=Fertilizer', '/purchases/new', '/materials/new'];
	const more = [
		'/plan/new',
		'/contacts/new',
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
		data: JSON.stringify({ title: '1 job to do', body: 'Water: today (P01)' }),
	});
	const shown = () =>
		page.evaluate(async () => {
			const all = await (await navigator.serviceWorker.ready).getNotifications();
			return all.map((n) => `${n.title}: ${n.body}`);
		});
	await expect.poll(shown).toEqual(['1 job to do: Water: today (P01)']);

	const worker = page.context().serviceWorkers()[0]!;
	await worker.evaluate(async () => {
		const scope = self as unknown as ServiceWorkerGlobalScope;
		const [notification] = await scope.registration.getNotifications();
		scope.dispatchEvent(new NotificationEvent('notificationclick', { notification: notification! }));
	});
	await expect(page).toHaveURL(rootbook.url + '/');
	expect(await shown()).toEqual([]);
});
