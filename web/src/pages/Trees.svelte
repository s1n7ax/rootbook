<script lang="ts">
	import Page from '../components/Page.svelte';
	import TreeTag from '../components/TreeTag.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show, showDue } from '../lib/dates.ts';

	const next = (id: string) => app.jobs.find((j) => j.date && j.trees.includes(id));
</script>

<Page title="Trees">
	{#snippet aside()}<a class="button" href="/trees/new">Add tree</a>{/snippet}
	{#if app.trees.length > 0}
		<ul class="list">
			{#each app.trees as { id, data } (id)}
				{@const job = next(id)}
				<li>
					<a class={{ dead: data.status === 'dead' }} href="/trees/{id}">
						<span class="top">
							<TreeTag {id} />
							<strong>{data.kind}</strong>
							<span>{data.status}</span>
							{#if app.isWaiting('trees', id)}<span class="soft small">Waiting to be sent</span>{/if}
						</span>
						{#if data.place}<span class="soft">{data.place}</span>{/if}
						<span class="small soft">
							{data.plantedDate ? `Planted ${show(data.plantedDate)}` : 'Not planted yet'}
						</span>
						{#if job}
							<span class={['small', { late: job.date < app.today }]}>
								{job.title}: {showDue(job.date, app.today).toLowerCase()}
							</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p>There are no trees yet. Add the first one, and give it the ID you write on its tag.</p>
	{/if}
</Page>

<style>
	a:not(.button) {
		display: grid !important;
		gap: 0.2rem;
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem;
	}

	.dead {
		opacity: 0.65;
	}

	.late {
		color: var(--late);
		font-weight: 650;
	}
</style>
