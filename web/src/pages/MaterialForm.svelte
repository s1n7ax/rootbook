<script lang="ts">
	import Form, { InputError } from '../components/Form.svelte';
	import NumberField from '../components/NumberField.svelte';
	import { inHand, inputUnits, showAmount, unitNames } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { newId, type Op, put, remove, type Unit } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('materials', id);
	// svelte-ignore state_referenced_locally
	const now = inHand(app.garden, old ? id : '');
	const inUse =
		app.garden.entries.some((e) => e.data.uses?.some((u) => u.material === id)) ||
		app.garden.purchases.some((p) => p.data.material === id) ||
		app.garden.plan.some((r) => r.data.material === id);

	let name = $state(old?.name ?? '');
	let unit = $state<Unit>(old?.unit ?? 'g');
	let fertilizer = $state(old?.fertilizer ?? false);
	let note = $state(old?.note ?? '');
	let counting = $state<'keep' | 'counted' | 'unknown'>('keep');
	let counted = $state<number | null>(null);
	let countDate = $state(app.today);

	async function save() {
		const wanted = name.trim().toLowerCase();
		if (app.garden.materials.some((m) => m.id !== id && m.data.name.trim().toLowerCase() === wanted))
			throw new InputError(`There is already a material called ${name.trim()}.`);
		const material = old ? id : newId();
		const ops: Op[] = [
			put('materials', material, { name: name.trim(), unit, fertilizer, note: note.trim() }),
		];
		if (counting !== 'keep')
			ops.push(
				put('counts', newId(), {
					material,
					date: countDate,
					amount: counting === 'counted' ? counted : null,
					createdAt: new Date().toISOString(),
				}),
			);
		await app.save(ops);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old?.name ?? 'Add material'}
		back="/materials"
		{save}
		remove={old && !inUse ? () => app.save([remove('materials', id)]) : undefined}
		removeQuestion="Delete this material and its counts?"
	>
		{#if old}
			<p>
				In hand:
				<strong>{now.left === null ? 'not counted yet' : showAmount(now.left, old.unit)}</strong>
			</p>
		{/if}
		<fieldset class="stack">
			<legend class="field">Set the real amount</legend>
			<label class="check"><input type="radio" value="keep" bind:group={counting} /> Leave it as it is</label>
			<label class="check"><input type="radio" value="counted" bind:group={counting} /> I counted it</label>
			{#if counting === 'counted'}
				{#key unit}
					<NumberField label="There is" bind:value={counted} units={inputUnits[unit]} required />
				{/key}
			{/if}
			<label class="check">
				<input type="radio" value="unknown" bind:group={counting} /> It is not counted yet
			</label>
			{#if counting !== 'keep'}
				<label class="field">On <input type="date" bind:value={countDate} max={app.today} required /></label>
			{/if}
		</fieldset>
		<label class="field">Name <input bind:value={name} required maxlength="100" /></label>
		<label class="field">
			Measured in
			{#if inUse}<span class="hint soft small">It is in use, so this cannot change any more.</span>{/if}
			<select aria-label="Measured in" bind:value={unit} disabled={inUse}>
				{#each Object.entries(unitNames) as [value, label] (value)}<option {value}>{label}</option>{/each}
			</select>
		</label>
		<label class="check"><input type="checkbox" bind:checked={fertilizer} /> It is a fertilizer</label>
		<label class="field">Note <textarea bind:value={note}></textarea></label>
	</Form>
{/if}

<style>
	fieldset {
		gap: 0.25rem;
	}

	legend {
		padding: 0;
	}
</style>
