<script lang="ts" module>
	import type { Material, Op, Use } from '../lib/model.ts';

	/** A use of a material while it is being typed. */
	export type TypedUse = { material: string; perTree: number | null; unknown: boolean; newName: string };

	export const emptyUse = (): TypedUse => ({ material: '', perTree: null, unknown: false, newName: '' });
	export const isNew = 'new';

	/** Turns what was typed into uses, and into the materials that have to be made for them. */
	export function readUses(
		typed: TypedUse[],
		fertilizer: boolean,
		makeId: () => string,
	): { uses: Use[]; ops: Op[] } {
		const ops: Op[] = [];
		const uses = typed.map((t) => {
			let material = t.material;
			if (material === isNew) {
				material = makeId();
				const data: Material = { name: t.newName.trim(), unit: 'g', fertilizer, note: '' };
				ops.push({ collection: 'materials', id: material, data });
			}
			return { material, perTree: t.unknown ? null : t.perTree };
		});
		return { uses, ops };
	}
</script>

<script lang="ts">
	import { inputUnits } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import NumberField from './NumberField.svelte';

	let {
		use = $bindable(),
		fertilizer,
		known = false,
		onremove,
	}: {
		use: TypedUse;
		fertilizer: boolean;
		/** The amount has to be known, as in the fertilizer plan. */
		known?: boolean;
		onremove?: () => void;
	} = $props();

	const offered = $derived(
		app.garden.materials
			.filter((m) => !fertilizer || m.data.fertilizer || m.id === use.material)
			.sort((a, b) => a.data.name.localeCompare(b.data.name)),
	);
	const unit = $derived(app.find('materials', use.material)?.unit ?? 'g');
</script>

<div class="use">
	<label class="field">
		{fertilizer ? 'Which fertilizer' : 'Material used'}
		<select bind:value={use.material} required>
			<option value="" disabled>Choose…</option>
			{#each offered as m (m.id)}<option value={m.id}>{m.data.name}</option>{/each}
			<option value={isNew}>{fertilizer ? 'A new fertilizer…' : 'A new material…'}</option>
		</select>
	</label>
	{#if use.material === isNew}
		<label class="field">Name <input bind:value={use.newName} required maxlength="100" /></label>
	{/if}
	{#if !use.unknown}
		{#key unit}
			<NumberField label="How much per tree" bind:value={use.perTree} units={inputUnits[unit]} required />
		{/key}
	{/if}
	{#if !known}
		<div class="row">
			<label class="check">
				<input type="checkbox" bind:checked={use.unknown} /> The amount is not known
			</label>
			{#if onremove}<button type="button" class="plain" onclick={onremove}>Remove</button>{/if}
		</div>
	{/if}
</div>

<style>
	.use {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		padding: 0.85rem;
		border-radius: 0.75rem;
		background: var(--frond-ground);
	}

	.row {
		justify-content: space-between;
	}
</style>
