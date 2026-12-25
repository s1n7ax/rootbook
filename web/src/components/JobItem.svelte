<script lang="ts">
	import { showAmount } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { addDays, show, showDue, showInterval } from '../lib/dates.ts';
	import { type DueJob, lastDone, lastFertilized, needsRain } from '../lib/due.ts';
	import { put } from '../lib/model.ts';
	import RainNote from './RainNote.svelte';
	import TreeTags from './TreeTags.svelte';

	let { job }: { job: DueJob } = $props();

	const own = $derived(app.find('jobs', job.key));
	const material = $derived(app.find('materials', job.material));
	const late = $derived(job.date !== '' && job.date < app.today);
	let postponing = $state(false);
	// svelte-ignore state_referenced_locally
	let to = $state(addDays(late || !job.date ? app.today : job.date, 1));

	async function postpone(e: SubmitEvent) {
		e.preventDefault();
		if (own) {
			const after = lastDone(app.garden.entries).get(job.key) ?? '';
			await app.save([put('jobs', job.key, { ...own, date: to, after })]);
		} else {
			const got = lastFertilized(app.garden.entries);
			await app.save(
				job.trees.map((tree) => {
					const id = `${tree}:${job.material}`;
					return put('postponements', id, {
						tree,
						material: job.material,
						date: to,
						after: got.get(id) ?? '',
					});
				}),
			);
		}
		postponing = false;
	}
</script>

<li class={{ late }}>
	<div class="line">
		{#if job.date}
			<p class="when">
				<strong>{showDue(job.date, app.today)}</strong>
				<span>{show(job.date, 'short')}</span>
			</p>
		{/if}
		<h3>
			<a href={own ? `/jobs/${job.key}` : '/plan'}>{job.title}</a>{#if material}, {showAmount(
					job.amount,
					material.unit,
				)}
				per tree{/if}
		</h3>
		{#if own?.note}<p class="pre soft">{own.note}</p>{/if}
		{#if own?.every}<p class="soft small">Repeats {showInterval(own.every)}</p>{/if}
		<TreeTags ids={job.trees} property={job.property} />
		{#if needsRain(job, app.today)}<RainNote property={job.property} />{/if}
		{#if postponing}
			<form class="row" onsubmit={postpone}>
				<label class="field">
					New date
					<input type="date" bind:value={to} min={app.today} required />
				</label>
				<button class="primary">Save date</button>
				<button type="button" onclick={() => (postponing = false)}>Cancel</button>
			</form>
		{:else}
			<div class="row">
				<a class="button primary" href="/log/new?job={encodeURIComponent(job.key)}">Done</a>
				<button onclick={() => (postponing = true)}>{job.date ? 'Postpone' : 'Set a date'}</button>
			</div>
		{/if}
	</div>
</li>

<style>
	.line {
		display: grid !important;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.55rem;
	}

	.when {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
	}

	.when strong {
		font-size: 1.3rem;
		line-height: 1.1;
		letter-spacing: -0.01em;
	}

	.when span {
		color: var(--soft);
	}

	.late .when strong {
		color: var(--late);
	}

	.late {
		box-shadow: inset 5px 0 var(--late);
	}

	h3 {
		font-size: 1.05rem;
		line-height: 1.3;
	}

	h3 a {
		color: inherit;
	}

	form {
		align-items: end;
	}
</style>
