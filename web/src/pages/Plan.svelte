<script lang="ts">
	import Page from '../components/Page.svelte';
	import TreeTags from '../components/TreeTags.svelte';
	import { showAmount } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { showInterval } from '../lib/dates.ts';
	import { sameKind } from '../lib/due.ts';

	const rows = $derived(
		app.garden.plan
			.map(({ id, data }) => ({ id, ...data, fertilizer: app.find('materials', data.material) }))
			.sort(
				(a, b) =>
					a.kind.localeCompare(b.kind) ||
					(a.fertilizer?.name ?? '').localeCompare(b.fertilizer?.name ?? '') ||
					a.fromMonths - b.fromMonths,
			),
	);
	const unplanted = $derived(
		app.trees.filter(
			({ data }) =>
				data.status !== 'dead' && !data.plantedDate && rows.some((r) => sameKind(r.kind, data.kind)),
		),
	);
</script>

<Page title="Fertilizer plan" back="/more">
	{#snippet aside()}<a class="button" href="/plan/new">Add row</a>{/snippet}
	{#if rows.length > 0}
		<ul class="list">
			{#each rows as row (row.id)}
				<li>
					<a href="/plan/{row.id}">
						<strong>
							{row.fertilizer?.name}, {showAmount(row.amount, row.fertilizer?.unit ?? 'g')} per tree
						</strong>
						<span>
							{row.kind}, {showInterval(row.every)}, from {row.fromMonths} months{row.untilMonths === null
								? ''
								: ` until ${row.untilMonths} months`}
						</span>
					</a>
				</li>
			{/each}
		</ul>
		{#if unplanted.length > 0}
			<p class="soft">No fertilizer job for these trees, because they have no planted date:</p>
			<TreeTags ids={unplanted.map((t) => t.id)} />
		{/if}
	{:else}
		<p>
			<strong>The plan is empty and needs filling in.</strong> Until then there are no fertilizer jobs. Ask your
			Coconut Development Officer which fertilizer a young palm gets, at which age, how often and how much.
		</p>
	{/if}
	<p class="soft">
		The age counts from the day a tree was planted. The next date counts from the last time the tree got that
		fertilizer. Apply on wet soil, never on dry soil.
	</p>
</Page>

<style>
	a:not(.button) {
		display: grid !important;
	}
</style>
