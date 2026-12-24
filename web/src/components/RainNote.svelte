<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { rainDays, rainyDays } from '../lib/due.ts';
	import Icon from './Icon.svelte';

	const rainy = $derived(app.rain && rainyDays(app.rain, app.today, app.settings.rainyMm));
</script>

<div class="rain">
	<Icon name="rain" />
	<div>
		{#if !rainy}
			<p>
				<strong>The rain forecast is missing.</strong>
				{#if app.settings.latitude === null}<a href="/settings">Set the garden's location</a>{/if}
			</p>
		{:else if rainy.length === 0}
			<p><strong>No rainy day in the next {rainDays} days.</strong></p>
		{:else}
			<p>
				<strong>Rain expected:</strong>
				{rainy.map((r) => `${show(r.date, 'short')} (${Math.round(r.mm)} mm)`).join(', ')}
			</p>
		{/if}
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
