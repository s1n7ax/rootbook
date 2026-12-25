<script lang="ts">
	import Page from '../components/Page.svelte';
	import PropertyChoice from '../components/PropertyChoice.svelte';
	import { showMoney } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { categoryTotals } from '../lib/categories.ts';
	import { show } from '../lib/dates.ts';
	import { newestFirst } from '../lib/history.ts';

	const purchases = $derived(
		app.garden.purchases
			.filter((p) => app.shows(p.data.property))
			.sort((a, b) => newestFirst(a.data, b.data)),
	);
	const total = $derived(sum(purchases));
	/** What each property has cost, and what was for all of them. */
	const totals = $derived(
		[
			...app.properties.map((p) => ({ id: p.id, name: p.data.name })),
			{ id: '', name: 'For all properties' },
		].map(({ id, name }) => ({ id, name, cents: sum(purchases.filter((p) => p.data.property === id)) })),
	);
	function sum(of: typeof app.garden.purchases): number {
		return of.reduce((all, p) => all + p.data.totalCents, 0);
	}
	const hasReceipt = (id: string) => app.garden.photos.some((p) => p.data.purchase === id);
</script>

<Page title="Purchases" back="/more">
	{#snippet aside()}<a class="button" href="/purchases/new">Add purchase</a>{/snippet}
	<PropertyChoice />
	{#if purchases.length > 0}
		<section>
			<p class="total"><span>Total so far</span><strong class="number">{showMoney(total)}</strong></p>
			<ul class="totals">
				{#each categoryTotals(purchases) as c (c.category)}
					<li><span>{c.category}</span><span class="number">{showMoney(c.cents)}</span></li>
				{/each}
			</ul>
			{#if app.several && !app.property}
				<h2>By property</h2>
				<ul class="totals">
					{#each totals as p (p.id)}
						<li><span>{p.name}</span><span class="number">{showMoney(p.cents)}</span></li>
					{/each}
				</ul>
			{/if}
		</section>
		<ul class="list">
			{#each purchases as { id, data } (id)}
				<li>
					<a href="/purchases/{id}">
						<span class="line-top">
							<strong>{data.item}</strong><span class="number">{showMoney(data.totalCents)}</span>
						</span>
						<span class="soft small">
							{[
								data.date ? show(data.date) : 'Date not known',
								data.category,
								data.place,
								app.several && !app.property && (app.propertyName(data.property) || 'All properties'),
							]
								.filter(Boolean)
								.join(', ')}
						</span>
						{#if data.receipt || hasReceipt(id)}
							<span class="soft small">
								{data.receipt ? `Receipt ${data.receipt}` : 'Receipt'}{hasReceipt(id) ? ', with photo' : ''}
							</span>
						{/if}
						{#if app.isWaiting('purchases', id)}<span class="small">Waiting to be sent</span>{/if}
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p>
			No purchase is written down{app.property ? ' for this property' : ''} yet. A purchase also shows in the event
			log, and adds to the materials in hand.
		</p>
	{/if}
</Page>

<style>
	h2 {
		margin-top: 1.25rem;
	}

	.total {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		font-size: 1.05rem;
	}

	.total strong {
		font-size: 1.7rem;
		letter-spacing: -0.015em;
	}

	.totals {
		margin-top: 0.4rem;
		border-top: 2px solid var(--ink);
	}

	.totals li,
	.line-top {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	.totals li {
		padding: 0.35rem 0;
		border-bottom: 1px solid var(--line);
	}

	a:not(.button) {
		display: grid !important;
		gap: 0.1rem;
	}
</style>
