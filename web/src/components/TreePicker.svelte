<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import TreeTag from './TreeTag.svelte';

	let {
		selected = $bindable(),
		property = '',
		label = 'Trees',
		hint = '',
	}: {
		selected: string[];
		/** Where the trees are, or empty for those of all properties. */
		property?: string;
		label?: string;
		hint?: string;
	} = $props();

	// Dead trees, and those of another property, are offered only where they are chosen already.
	const offered = $derived(
		app.trees.filter(
			({ id, data }) =>
				selected.includes(id) || (data.status !== 'dead' && (!property || data.property === property)),
		),
	);
	const named = (tree: (typeof offered)[0]) => app.several && tree.data.property !== property;
	const all = $derived(offered.length > 0 && offered.every((t) => selected.includes(t.id)));
</script>

<fieldset class="field">
	<legend>{label}</legend>
	{#if hint}<p class="hint soft small">{hint}</p>{/if}
	<div class="row">
		{#each offered as tree (tree.id)}
			<label>
				<input type="checkbox" value={tree.id} bind:group={selected} />
				{#if named(tree)}<span>{app.propertyName(tree.data.property)}</span>{/if}
				<TreeTag id={tree.id} />
			</label>
		{/each}
		{#if offered.length > 1}
			<button type="button" class="plain" onclick={() => (selected = all ? [] : offered.map((t) => t.id))}>
				{all ? 'None' : 'All'}
			</button>
		{/if}
		{#if offered.length === 0}<p class="hint soft">
				There are no trees{property && app.several ? ' in this property' : ''} yet.
			</p>{/if}
	</div>
</fieldset>

<style>
	legend {
		padding: 0;
		margin-bottom: 0.25rem;
	}

	label {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.75rem;
		padding: 0.3rem 0.6rem;
		border: 1.5px solid #8b9d93;
		border-radius: 0.6rem;
		background: var(--paper);
	}

	label:has(:checked) {
		border-color: var(--frond);
		background: var(--frond-ground);
	}

	input {
		width: 1.2rem;
		height: 1.2rem;
		margin: 0;
		accent-color: var(--frond);
	}
</style>
