<script lang="ts">
	import JobItem from '../components/JobItem.svelte';
	import Page from '../components/Page.svelte';
	import PropertyChoice from '../components/PropertyChoice.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { type DueJob, needsRain } from '../lib/due.ts';
	import { pushState } from '../lib/push.ts';

	const jobs = $derived(app.jobs.filter((j) => app.shows(j.property)));
	const groups = $derived(
		[
			{ title: 'Overdue', jobs: jobs.filter((j) => j.date && j.date < app.today) },
			{ title: 'Due now', jobs: jobs.filter((j) => j.date === app.today) },
			{ title: 'Coming up', jobs: jobs.filter((j) => j.date > app.today) },
			{ title: 'Without a date', jobs: jobs.filter((j) => !j.date) },
		].filter((g) => g.jobs.length > 0) as { title: string; jobs: DueJob[] }[],
	);
	/** The jobs that are due where the owner is not looking. */
	const elsewhere = $derived(
		[
			...app.properties.map((p) => ({ id: p.id, name: `in ${p.data.name}` })),
			{ id: '', name: 'for no property' },
		]
			.map(({ id, name }) => {
				const n = app.shows(id)
					? 0
					: app.jobs.filter((j) => j.property === id && j.date && j.date <= app.today).length;
				return { id, n, text: `${n === 1 ? '1 job is' : `${n} jobs are`} due ${name}.` };
			})
			.filter((place) => place.n > 0),
	);
	const rain = $derived(
		jobs.some((j) => needsRain(j, app.today)) && app.properties.some((p) => app.rainAt(p.id) !== null),
	);
</script>

<Page title={show(app.today, 'full')}>
	{#snippet aside()}<a class="button" href="/jobs/new">Add job</a>{/snippet}
	{#await pushState() then state}
		{#if state === 'off'}
			<p>Reminders are off on this device. <a href="/settings">Turn them on</a></p>
		{/if}
	{/await}
	<PropertyChoice />
	{#if elsewhere.length > 0}
		<div class="elsewhere">
			{#each elsewhere as place (place.id)}<p>{place.text}</p>{/each}
			<button onclick={() => app.choose('')}>Show all properties</button>
		</div>
	{/if}
	{#each groups as group (group.title)}
		<section>
			<h2>{group.title}</h2>
			<ul class="list">
				{#each group.jobs as job (job.key)}<JobItem {job} />{/each}
			</ul>
		</section>
	{:else}
		<div class="stack">
			<p>
				No job is waiting{app.property ? ' here' : ''}. Add one, such as watering or the next measurement, and
				Rootbook reminds you on the day.
			</p>
			{#if app.trees.length === 0}
				<p>
					Start with your trees: <a href="/trees/new">add a tree</a>, or
					<a href="/settings">load an export file</a>.
				</p>
			{/if}
		</div>
	{/each}
	{#if app.garden.plan.length === 0 && app.trees.length > 0}
		<p class="soft">
			There are no fertilizer jobs, because <a href="/plan">the fertilizer plan</a> is empty.
		</p>
	{/if}
	{#if rain}
		<p class="soft small">
			Rain forecast by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY
			4.0)
		</p>
	{/if}
</Page>

<style>
	.elsewhere {
		display: grid;
		justify-items: start;
		gap: 0.5rem;
		padding: 0.75rem 0.85rem;
		border-radius: 0.6rem;
		background: var(--late-ground);
		color: var(--late);
		font-weight: 600;
	}

	h2 {
		margin-bottom: 0.4rem;
	}
</style>
