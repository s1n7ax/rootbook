<script lang="ts">
	import Page from '../components/Page.svelte';
	import { inHand, showAmount } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';

	const materials = $derived(
		app.garden.materials
			.map(({ id, data }) => ({
				id,
				...data,
				amounts: app.placesOf(data).map((p) => ({ ...p, ...inHand(app.garden, { id, ...data }, p.id) })),
			}))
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
						{#if m.amounts.length > 1}<strong>{m.name}</strong>{/if}
						{#each m.amounts as here (here.id)}
							<span class="top">
								{#if m.amounts.length > 1}<span>{here.name}</span>{:else}<strong>{m.name}</strong>{/if}
								{#if here.left === null}
									<span class="soft">Not counted yet</span>
								{:else}
									<strong class={['number', { short: here.left < 0 }]}>
										{showAmount(here.left, m.unit)}
									</strong>
								{/if}
							</span>
							{#if here.left !== null && here.left < 0}
								<span class="short small">More was used than was bought. Count it again.</span>
							{:else if here.left !== null && here.countedOn}
								<span class="soft small">Counted on {show(here.countedOn)}</span>
							{/if}
						{/each}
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
