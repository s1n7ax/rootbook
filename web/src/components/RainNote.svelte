<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { rainDays, rainyDays } from '../lib/due.ts';
	import Icon from './Icon.svelte';

	let { property }: { property: string } = $props();

	// A job for no property may be done in any of them.
	const places = $derived(
		app.properties
			.filter((p) => !property || p.id === property)
			.map(({ id, data }) => {
				const rain = app.rainAt(id);
				return {
					id,
					name: property ? '' : data.name,
					placed: data.latitude !== null,
					rainy: rain && rainyDays(rain, app.today, app.settings.rainyMm),
				};
			}),
	);
</script>

<div class="rain">
	<Icon name="rain" />
	<div>
		{#each places as { id, name, placed, rainy } (id)}
			<p>
				{#if name && app.several}{name}:{/if}
				{#if !rainy}
					<strong>The rain forecast is missing.</strong>
					{#if !placed}<a href="/properties/{id}">Set the location</a>{/if}
				{:else if rainy.length === 0}
					<strong>No rainy day in the next {rainDays} days.</strong>
				{:else}
					<strong>Rain expected:</strong>
					{rainy.map((r) => `${show(r.date, 'short')} (${Math.round(r.mm)} mm)`).join(', ')}
				{/if}
			</p>
		{/each}
		<p>Apply on wet soil, never on dry soil.</p>
	</div>
</div>

<style>
	.rain {
		display: flex;
		gap: 0.6rem;
		padding: 0.6rem 0.75rem;
		border-radius: 0.6rem;
		background: var(--rain-ground);
		color: var(--rain);
		font-size: 0.95rem;
	}

	a {
		color: inherit;
	}
</style>
