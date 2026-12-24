<script lang="ts">
	import { showAmount, showMoney } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import type { LogLine } from '../lib/history.ts';
	import type { Use } from '../lib/model.ts';
	import PhotoStrip from './PhotoStrip.svelte';
	import TreeTags from './TreeTags.svelte';

	/** On a tree's own page the measurements are only that tree's. */
	let { line, tree }: { line: LogLine; tree?: string } = $props();

	const waiting = $derived(app.isWaiting(line.kind === 'entry' ? 'entries' : 'purchases', line.id));
	const photos = $derived(
		app.garden.photos.filter((p) => (line.kind === 'entry' ? p.data.entry : p.data.purchase) === line.id),
	);
	const measured = $derived(
		line.kind === 'entry'
			? Object.entries(line.data.measures ?? {}).filter(([id]) => !tree || id === tree)
			: [],
	);

	function showUse(use: Use): string {
		const material = app.find('materials', use.material);
		if (!material) return '';
		const amount =
			use.perTree === null ? 'amount not known' : `${showAmount(use.perTree, material.unit)} per tree`;
		return `${material.name}, ${amount}`;
	}
</script>

<li>
	<div class="line">
		<div class="head">
			<h3>
				<a href={line.kind === 'entry' ? `/log/${line.id}` : `/purchases/${line.id}`}>
					{line.kind === 'entry' ? line.data.action : 'Bought'}
				</a>
			</h3>
			{#if waiting}<span class="waiting">Waiting to be sent</span>{/if}
			{#if line.trees.length > 0}<TreeTags ids={line.trees} />{/if}
		</div>
		{#if line.kind === 'purchase'}
			<p>{line.data.item}, <span class="number">{showMoney(line.data.totalCents)}</span></p>
		{:else}
			{#each line.data.uses ?? [] as use, i (i)}<p>{showUse(use)}</p>{/each}
			{#if line.data.how}<p>{line.data.how}</p>{/if}
			{#each measured as [id, m] (id)}
				<p>
					{#if !tree}{app.treeIdOf(id)}:{/if}
					{[m.heightCm !== null && `${m.heightCm} cm`, m.leaves !== null && `${m.leaves} leaves`]
						.filter(Boolean)
						.join(', ')}
				</p>
			{/each}
		{/if}
		{#if line.data.details}<p class="pre soft">{line.data.details}</p>{/if}
		{#if photos.length > 0}<PhotoStrip {photos} />{/if}
	</div>
</li>

<style>
	.line {
		display: grid !important;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.35rem;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 0.6rem;
	}

	h3 {
		font-size: 1.05rem;
	}

	h3 a {
		color: inherit;
	}

	.waiting {
		padding: 0.05rem 0.5rem;
		border-radius: 1rem;
		background: var(--rain-ground);
		color: var(--rain);
		font-size: 0.85rem;
		font-weight: 650;
	}
</style>
