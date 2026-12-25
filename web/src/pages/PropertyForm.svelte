<script lang="ts">
	import Form, { InputError } from '../components/Form.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { newId, put, remove } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('properties', id);
	const { trees, entries, jobs, purchases } = app.garden;
	const inUse =
		[...trees, ...entries, ...jobs, ...purchases].some((r) => r.data.property === id) ||
		purchases.some((p) => p.data.keptAt === id);

	let name = $state(old?.name ?? freeName());
	let latitude = $state(old?.latitude?.toFixed(2) ?? '');
	let longitude = $state(old?.longitude?.toFixed(2) ?? '');
	let answer = $state('');

	/** About 1 km. The exact place is not kept. */
	const rounded = (s: string) => (s.trim() === '' ? null : Math.round(Number(s) * 100) / 100);

	function isTaken(wanted: string): boolean {
		return app.properties.some((p) => p.id !== id && p.data.name.toLowerCase() === wanted.toLowerCase());
	}

	function freeName(): string {
		let n = app.properties.length + 1;
		while (isTaken(`Property ${n}`)) n++;
		return `Property ${n}`;
	}

	async function save() {
		const wanted = name.trim();
		if (isTaken(wanted)) throw new InputError(`There is already a property called ${wanted}.`);
		if ((latitude.trim() === '') !== (longitude.trim() === ''))
			throw new InputError('The location needs both numbers.');
		await app.save([
			put('properties', old ? id : newId(), {
				name: wanted,
				latitude: rounded(latitude),
				longitude: rounded(longitude),
			}),
		]);
	}

	function here() {
		answer = 'One moment…';
		if (!navigator.geolocation) return void (answer = 'This browser does not know where it is.');
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				latitude = coords.latitude.toFixed(2);
				longitude = coords.longitude.toFixed(2);
				answer = 'Filled in. Save it if you are at this property now.';
			},
			() => (answer = 'The browser did not give the location. Type the two numbers instead.'),
			{ timeout: 20_000 },
		);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old?.name ?? 'Add property'}
		back="/properties"
		{save}
		remove={old && app.several && !inUse ? () => app.save([remove('properties', id)]) : undefined}
		removeQuestion="Delete this property? Nothing belongs to it."
	>
		<label class="field">
			Name <input bind:value={name} required maxlength="100" autocomplete="off" />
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
		<div class="row">
			<button type="button" onclick={here}>Use where I am now</button>
			<span role="status">{answer}</span>
		</div>
		{#if old && app.several && inUse}
			<p class="small soft">
				It can only be deleted while no tree, job, purchase or log entry belongs to it.
			</p>
		{/if}
	</Form>
{/if}
