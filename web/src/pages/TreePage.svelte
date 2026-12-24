<script lang="ts">
	import JobItem from '../components/JobItem.svelte';
	import LogList from '../components/LogList.svelte';
	import Page from '../components/Page.svelte';
	import PhotoPicker from '../components/PhotoPicker.svelte';
	import PhotoStrip from '../components/PhotoStrip.svelte';
	import TreeTag from '../components/TreeTag.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { eventLog, newestFirst, photosOf } from '../lib/history.ts';
	import { put } from '../lib/model.ts';
	import type { NewPhoto } from '../lib/photos.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();

	const tree = $derived(app.find('trees', id));
	const jobs = $derived(app.jobs.filter((j) => j.trees.includes(id)));
	const lines = $derived(eventLog(app.garden).filter((l) => l.trees.includes(id)));
	const photos = $derived(photosOf(app.garden, id));
	const measures = $derived(
		app.garden.entries
			.filter((e) => e.data.measures?.[id])
			.sort((a, b) => newestFirst(a.data, b.data))
			.map((e) => ({ id: e.id, date: e.data.date, ...e.data.measures![id]! })),
	);
	const earlier = $derived(
		(tree?.former ?? []).map((f) => {
			const elsewhere = f.property !== tree?.property && app.propertyName(f.property);
			return elsewhere ? `${f.treeId} (${elsewhere})` : f.treeId;
		}),
	);
	const details = $derived(
		tree
			? [
					['Property', app.several && app.propertyName(tree.property)],
					['Earlier ID', earlier.join(', ')],
					['Kind', tree.kind],
					['Status', tree.status],
					['Type', tree.type],
					['Bought', tree.boughtDate && show(tree.boughtDate)],
					['From', tree.source],
					['Planted', tree.plantedDate && show(tree.plantedDate)],
					['Place', tree.place],
				].filter(([, value]) => value)
			: [],
	);

	let added = $state.raw<NewPhoto[]>([]);
	async function addPhotos() {
		const createdAt = new Date().toISOString();
		const ops = added.map((p) => put('photos', p.stored.id, { date: p.date, note: '', tree: id, createdAt }));
		await app.save(
			ops,
			added.map((p) => p.stored),
		);
		added = [];
	}
</script>

{#if !tree}
	<NotFound />
{:else}
	<Page title={tree.treeId} back="/trees">
		{#snippet heading()}<TreeTag {id} large />{/snippet}
		{#snippet aside()}<a class="button" href="/trees/{id}/edit">Edit</a>{/snippet}
		<section class="stack">
			<dl>
				{#each details as [name, value] (name)}<dt>{name}</dt>
					<dd>{value}</dd>{/each}
			</dl>
			{#if tree.notes}<p class="pre">{tree.notes}</p>{/if}
		</section>
		<section class="stack">
			<h2>Photos</h2>
			{#if photos.length > 0}<PhotoStrip {photos} editable />{/if}
			<PhotoPicker label="" bind:photos={added} onadd={addPhotos} />
		</section>
		{#if jobs.length > 0}
			<section>
				<h2>Jobs</h2>
				<ul class="list">
					{#each jobs as job (job.key)}<JobItem {job} />{/each}
				</ul>
			</section>
		{/if}
		<section>
			<div class="title">
				<h2>Measurements</h2>
				<a class="button" href="/log/new?action=Measured&tree={id}">Measure</a>
			</div>
			{#if measures.length > 0}
				<table>
					<thead><tr><th>Date</th><th>Height</th><th>Leaves</th></tr></thead>
					<tbody>
						{#each measures as m (m.id)}
							<tr>
								<td><a href="/log/{m.id}">{show(m.date)}</a></td>
								<td>{m.heightCm === null ? '' : `${m.heightCm} cm`}</td>
								<td>{m.leaves ?? ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else}
				<p class="soft">Nothing was measured yet.</p>
			{/if}
		</section>
		<section class="stack">
			<div class="title">
				<h2>History</h2>
				<a class="button" href="/log/new?tree={id}">Add entry</a>
			</div>
			{#if lines.length > 0}<LogList {lines} tree={id} />{:else}<p class="soft">Nothing happened yet.</p>{/if}
		</section>
	</Page>
{/if}

<style>
	dl {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 0.3rem 1rem;
	}

	dt {
		color: var(--soft);
	}

	h2 {
		margin-bottom: 0.4rem;
	}

	.title {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.4rem;
	}

	.title h2 {
		margin: 0;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}

	th,
	td {
		padding: 0.45rem 0.5rem 0.45rem 0;
		border-bottom: 1px solid var(--line);
		text-align: left;
	}

	th {
		color: var(--soft);
		font-weight: 600;
	}
</style>
