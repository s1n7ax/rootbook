<script lang="ts">
	import Page from '../components/Page.svelte';
	import PropertyChoice from '../components/PropertyChoice.svelte';
	import TreeTag from '../components/TreeTag.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show, showDue } from '../lib/dates.ts';
	import type { Tree } from '../lib/model.ts';

	const shown = $derived(app.trees.filter((t) => app.shows(t.data.property)));
	const groups = $derived(
		[...new Set(shown.map((t) => t.data.property))].map((id) => ({
			id,
			trees: shown
				.filter((t) => t.data.property === id)
				.map((t) => ({ ...t, job: app.jobs.find((j) => j.date && j.trees.includes(t.id)) })),
		})),
	);
	const saysKind = (tree: Tree) => tree.treeId.toLowerCase().includes(tree.kind.toLowerCase());
</script>

<Page title="Trees">
	{#snippet aside()}<a class="button" href="/trees/new">Add tree</a>{/snippet}
	<PropertyChoice />
	{#each groups as group (group.id)}
		<section>
			{#if app.several && !app.property}<h2>{app.propertyName(group.id)}</h2>{/if}
			<ul class="list">
				{#each group.trees as { id, data, job } (id)}
					<li>
						<a class={{ dead: data.status === 'dead' }} href="/trees/{id}">
							<span class="top">
								<TreeTag {id} />
								{#if !saysKind(data)}<strong>{data.kind}</strong>{/if}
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
		</section>
	{:else}
		<p>
			There are no trees{app.property ? ' in this property' : ''} yet. Add the first one, and write its ID on a
			tag next to it.
		</p>
	{/each}
</Page>

<style>
	h2 {
		margin-bottom: 0.4rem;
	}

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
