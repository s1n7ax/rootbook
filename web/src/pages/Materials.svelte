<script lang="ts">
	import Page from '../components/Page.svelte';
	import { inHand, showAmount } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';

	const materials = $derived(
		app.garden.materials
			.map(({ id, data }) => ({ id, ...data, ...inHand(app.garden, id) }))
			.sort((a, b) => a.name.localeCompare(b.name)),
	);
</script>

<Page title="Materials in hand" back="/more">
	{#snippet aside()}<a class="button" href="/materials/new">Add material</a>{/snippet}
	{#if materials.length > 0}
		<ul class="list">
			{#each materials as m (m.id)}
				<li>
					<a href="/materials/{m.id}">
						<span class="top">
							<strong>{m.name}</strong>
							{#if m.left === null}
								<span class="soft">Not counted yet</span>
							{:else}
								<strong class={['number', { short: m.left < 0 }]}>{showAmount(m.left, m.unit)}</strong>
							{/if}
						</span>
						{#if m.left !== null && m.left < 0}
							<span class="short small">More was used than was bought. Count it again.</span>
						{:else if m.countedOn}
							<span class="soft small">Counted on {show(m.countedOn)}</span>
						{/if}
						{#if m.note}<span class="soft small pre">{m.note}</span>{/if}
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p>
			There are no materials yet. Add what you buy in amounts and use up on the trees, such as compost or
			husks.
		</p>
	{/if}
</Page>

<style>
	a:not(.button) {
		display: grid !important;
		gap: 0.1rem;
	}

	.top {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	.short {
		color: var(--late);
	}
</style>
