<script lang="ts">
	import Choices from '../components/Choices.svelte';
	import Form, { InputError } from '../components/Form.svelte';
	import IntervalField from '../components/IntervalField.svelte';
	import MaterialUse, { emptyUse, readUses, type TypedUse } from '../components/MaterialUse.svelte';
	import NumberField from '../components/NumberField.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { type Interval, newId, put, remove } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('plan', id);

	let kind = $state(old?.kind ?? app.trees[0]?.data.kind ?? 'Coconut');
	let use = $state<TypedUse>({ ...emptyUse(), material: old?.material ?? '', perTree: old?.amount ?? null });
	let fromMonths = $state<number | null>(old?.fromMonths ?? null);
	let untilMonths = $state<number | null>(old?.untilMonths ?? null);
	let n = $state<number | null>(old?.every.n ?? null);
	let unit = $state<Interval['unit']>(old?.every.unit ?? 'month');

	async function save() {
		if (!use.perTree) throw new InputError('Say how much a tree gets.');
		if (fromMonths === null) throw new InputError('Say from which age.');
		if (untilMonths !== null && untilMonths <= fromMonths)
			throw new InputError('The last age must be above the starting age.');
		if (!n) throw new InputError('Say how often.');
		const { uses, ops } = readUses([use], true, newId);
		await app.save([
			...ops,
			put('plan', old ? id : newId(), {
				kind: kind.trim(),
				material: uses[0]!.material,
				fromMonths,
				untilMonths,
				every: { n, unit },
				amount: use.perTree,
			}),
		]);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old ? 'Edit plan row' : 'Add plan row'}
		back="/plan"
		{save}
		remove={old && (() => app.save([remove('plan', id)]))}
		removeQuestion="Delete this row? Its fertilizer jobs disappear, and the log stays as it is."
	>
		<label class="field">
			Kind of tree <input bind:value={kind} list="kinds" required maxlength="100" />
		</label>
		<MaterialUse bind:use fertilizer known />
		<div class="pair">
			<NumberField
				label="From age"
				units={[{ label: 'months', size: 1 }]}
				bind:value={fromMonths}
				whole
				required
			/>
			<NumberField label="Until age" units={[{ label: 'months', size: 1 }]} bind:value={untilMonths} whole />
		</div>
		<p class="small soft">Leave "Until age" empty when it goes on forever.</p>
		<IntervalField bind:n bind:unit />
	</Form>
	<Choices id="kinds" values={app.trees.map((t) => t.data.kind)} />
{/if}
