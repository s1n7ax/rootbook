<script lang="ts">
	import Page from '../components/Page.svelte';
	import { showMoney } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';

	const total = $derived(app.garden.purchases.reduce((sum, p) => sum + p.data.totalCents, 0));
	const links = $derived([
		{ href: '/purchases', title: 'Purchases', now: `${showMoney(total)} so far` },
		{ href: '/materials', title: 'Materials in hand', now: `${app.garden.materials.length} materials` },
		{
			href: '/plan',
			title: 'Fertilizer plan',
			now: app.garden.plan.length === 0 ? 'Empty, needs filling in' : `${app.garden.plan.length} rows`,
		},
		{
			href: '/properties',
			title: 'Properties',
			now: app.several ? app.properties.map((p) => p.data.name).join(', ') : 'Location, or add another one',
		},
		{ href: '/contacts', title: 'Contacts', now: `${app.garden.contacts.length} contacts` },
		{ href: '/settings', title: 'Settings', now: 'Reminders, rain, export file' },
	]);
</script>

<Page title="More">
	<ul class="list">
		{#each links as link (link.href)}
			<li><a href={link.href}><strong>{link.title}</strong><span class="soft">{link.now}</span></a></li>
		{/each}
	</ul>
</Page>

<style>
	a {
		display: flex !important;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.1rem 1rem;
	}
</style>
