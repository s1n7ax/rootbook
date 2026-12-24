<script lang="ts">
	import JobItem from '../components/JobItem.svelte';
	import Page from '../components/Page.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { type DueJob, needsRain } from '../lib/due.ts';
	import { pushState } from '../lib/push.ts';

	const groups = $derived(
		[
			{ title: 'Overdue', jobs: app.jobs.filter((j) => j.date && j.date < app.today) },
			{ title: 'Due now', jobs: app.jobs.filter((j) => j.date === app.today) },
			{ title: 'Coming up', jobs: app.jobs.filter((j) => j.date > app.today) },
			{ title: 'Without a date', jobs: app.jobs.filter((j) => !j.date) },
		].filter((g) => g.jobs.length > 0) as { title: string; jobs: DueJob[] }[],
	);
	const rain = $derived(app.rain !== null && app.jobs.some((j) => needsRain(j, app.today)));
</script>

<Page title={show(app.today, 'full')}>
	{#snippet aside()}<a class="button" href="/jobs/new">Add job</a>{/snippet}
	{#await pushState() then state}
		{#if state === 'off'}
			<p>Reminders are off on this device. <a href="/settings">Turn them on</a></p>
		{/if}
	{/await}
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
				No job is waiting. Add one, such as watering or the next measurement, and Rootbook reminds you on the
				day.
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
	h2 {
		margin-bottom: 0.4rem;
	}
</style>
