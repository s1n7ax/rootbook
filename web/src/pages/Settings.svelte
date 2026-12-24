<script lang="ts">
	import NumberField from '../components/NumberField.svelte';
	import Page from '../components/Page.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { put } from '../lib/model.ts';
	import { NotificationsError, pushState, type PushState, turnOff, turnOn } from '../lib/push.ts';
	import { OfflineError, RefusedError, request } from '../lib/sync.ts';

	let push = $state<PushState>();
	void pushState().then((s) => (push = s));

	const old = app.settings;
	let reminderTime = $state(old.reminderTime);
	let timeZone = $state(old.timeZone);
	let latitude = $state(old.latitude?.toFixed(2) ?? '');
	let longitude = $state(old.longitude?.toFixed(2) ?? '');
	let rainyMm = $state<number | null>(old.rainyMm);
	const zones = [...new Set([old.timeZone, ...Intl.supportedValuesOf('timeZone')])].sort();

	let busy = $state('');
	let leaving = $state(false);
	let said = $state<{ about: string; text: string; bad: boolean }>();

	/** Runs one task of this page, and says next to its button how it went. */
	async function run(about: string, work: () => Promise<string>) {
		busy = about;
		said = undefined;
		try {
			said = { about, text: await work(), bad: false };
		} catch (err) {
			console.warn('a task on the settings page failed', err);
			const known = [NotificationsError, OfflineError, RefusedError, PlaceError].some(
				(k) => err instanceof k,
			);
			said = { about, text: known ? (err as Error).message : 'It did not work. Try again.', bad: true };
		}
		busy = '';
	}

	/** The browser did not say where the device is. */
	class PlaceError extends Error {
		override name = 'PlaceError';
	}

	async function toggle() {
		if (push === 'on') await turnOff();
		else await turnOn();
		push = await pushState();
		return push === 'on' ? 'Reminders are on for this device.' : 'Reminders are off for this device.';
	}

	async function test() {
		await request('POST', '/api/push/test');
		return 'Sent. It should arrive within a minute.';
	}

	/** About 1 km. The exact garden is not kept. */
	const rounded = (s: string) => (s.trim() === '' ? null : Math.round(Number(s) * 100) / 100);

	async function saveGarden() {
		if ((latitude.trim() === '') !== (longitude.trim() === ''))
			throw new PlaceError('The location needs both numbers.');
		await app.save([
			put('settings', 'app', {
				reminderTime,
				timeZone,
				latitude: rounded(latitude),
				longitude: rounded(longitude),
				rainyMm: rainyMm || old.rainyMm,
			}),
		]);
		return 'Saved.';
	}

	function here(): Promise<string> {
		return new Promise((resolve, reject) => {
			if (!navigator.geolocation) return reject(new PlaceError('This browser does not know where it is.'));
			navigator.geolocation.getCurrentPosition(
				({ coords }) => {
					latitude = coords.latitude.toFixed(2);
					longitude = coords.longitude.toFixed(2);
					resolve('Filled in. Save it if you are in the garden now.');
				},
				() => reject(new PlaceError('The browser did not give the location. Type the two numbers instead.')),
				{ timeout: 20_000 },
			);
		});
	}

	async function load(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		if (!file) return;
		await run('backup', async () => {
			const { records } = await (await request('POST', '/api/import', file)).json();
			await app.sync();
			return `Loaded ${records} records.`;
		});
		input.value = '';
	}

	async function signOut() {
		await turnOff().catch((err) => console.info('the push subscription stays with the browser', err));
		await app.signOut();
		return '';
	}
</script>

{#snippet answer(about: string)}
	{#if said?.about === about && said.text}
		<p class={said.bad ? 'error' : 'ok'} role="status">{said.text}</p>
	{/if}
{/snippet}

<Page title="Settings" back="/more">
	<section class="stack">
		<h2>Reminders on this device</h2>
		{#if push === 'impossible'}
			<p>
				This browser cannot show reminders here. They need an HTTPS address, and on an iPhone also the app on
				the home screen: tap Share, then "Add to Home Screen", and open it from there.
			</p>
		{:else if push === 'blocked'}
			<p>Notifications are blocked for Rootbook. Allow them in the browser's settings for this site.</p>
		{:else if push}
			<div class="row">
				<button
					class={{ primary: push === 'off' }}
					disabled={busy !== ''}
					onclick={() => run('push', toggle)}
				>
					{push === 'on' ? 'Turn reminders off' : 'Turn reminders on'}
				</button>
				{#if push === 'on'}
					<button disabled={busy !== ''} onclick={() => run('push', test)}>Send a test notification</button>
				{/if}
			</div>
		{/if}
		{@render answer('push')}
	</section>

	<form
		class="stack"
		onsubmit={(e) => {
			e.preventDefault();
			void run('garden', saveGarden);
		}}
	>
		<h2>Garden</h2>
		<label class="field">
			Time of the daily reminder <input type="time" bind:value={reminderTime} required />
		</label>
		<label class="field">
			Time zone
			<select bind:value={timeZone}>
				{#each zones as z (z)}<option>{z}</option>{/each}
			</select>
		</label>
		<div class="pair">
			<label class="field">
				Latitude
				<input
					type="number"
					step="any"
					min="-90"
					max="90"
					bind:value={() => latitude, (v) => (latitude = String(v ?? ''))}
				/>
			</label>
			<label class="field">
				Longitude
				<input
					type="number"
					step="any"
					min="-180"
					max="180"
					bind:value={() => longitude, (v) => (longitude = String(v ?? ''))}
				/>
			</label>
		</div>
		<p class="small soft">
			For the rain forecast. It is rounded to about 1 km, and sent only to
			<a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
		</p>
		<div><button type="button" onclick={() => run('garden', here)}>Use where I am now</button></div>
		<NumberField
			label="A day is rainy from this much rain"
			units={[{ label: 'mm', size: 1 }]}
			bind:value={rainyMm}
			required
		/>
		{@render answer('garden')}
		<div><button class="primary" disabled={busy !== ''}>Save</button></div>
	</form>

	<section class="stack">
		<h2>Export file</h2>
		<p>One file with everything, photos included. Keep one somewhere else, in case the homelab breaks.</p>
		<div class="row">
			<a class="button" href="/api/export" download>Download export file</a>
			<label class={['button', { busy: busy === 'backup' }]}>
				{busy === 'backup' ? 'Loading…' : 'Load an export file'}
				<input type="file" accept=".zip,application/zip" onchange={load} disabled={busy !== ''} />
			</label>
		</div>
		<p class="small soft">
			Loading adds what is in the file and replaces records it also has. Nothing is deleted.
		</p>
		{@render answer('backup')}
	</section>

	<section class="stack">
		<h2>This device</h2>
		{#if !leaving}
			<div><button onclick={() => (leaving = true)}>Sign out</button></div>
		{:else}
			<p>
				Signing out removes the copy of your records from this device.
				{#if app.queue.length > 0}
					<strong>{app.queue.length} of your changes were not sent yet and will be lost.</strong>
				{/if}
			</p>
			<div class="row">
				<button class="danger" disabled={busy !== ''} onclick={() => run('leave', signOut)}>Sign out</button>
				<button onclick={() => (leaving = false)}>Stay signed in</button>
			</div>
		{/if}
		{@render answer('leave')}
	</section>
	<p class="small soft">
		Rootbook is free software under the
		<a href="https://github.com/s1n7ax/rootbook/blob/main/LICENSE" target="_blank" rel="noreferrer">
			GPL-3.0
		</a>.
	</p>
</Page>

<style>
	label.button {
		position: relative;
	}

	label.button:focus-within {
		outline: 3px solid var(--rain);
		outline-offset: 2px;
	}

	input[type='file'] {
		position: absolute;
		inset: 0;
		width: 100%;
		opacity: 0;
	}

	.ok {
		color: var(--frond);
		font-weight: 600;
	}
</style>
