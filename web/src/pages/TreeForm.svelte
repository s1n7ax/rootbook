<script lang="ts">
	import Form, { InputError } from '../components/Form.svelte';
	import { app, nextTreeId, usedTreeIds } from '../lib/app.svelte.ts';
	import { newId, put, type Status, statuses } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('trees', id);

	let treeId = $state(old?.treeId ?? nextTreeId(app.garden.trees));
	let kind = $state(old?.kind ?? app.trees.at(-1)?.data.kind ?? 'Coconut');
	let type = $state(old?.type ?? '');
	let boughtDate = $state(old?.boughtDate ?? '');
	let source = $state(old?.source ?? '');
	let plantedDate = $state(old?.plantedDate ?? '');
	let place = $state(old?.place ?? '');
	let status = $state<Status>(old?.status ?? 'in polybag');
	let notes = $state(old?.notes ?? '');
	const known = (pick: 'kind' | 'type' | 'source') =>
		[...new Set(app.garden.trees.map((t) => t.data[pick]).filter(Boolean))].sort();

	async function save() {
		const wanted = treeId.trim().toUpperCase();
		if (usedTreeIds(app.garden.trees.filter((t) => t.id !== id)).includes(wanted))
			throw new InputError(`${wanted} is already used, and an ID is never used twice. Choose another one.`);
		const formerIds = [...new Set([...(old?.formerIds ?? []), ...(old ? [old.treeId] : [])])];
		await app.save([
			put('trees', old ? id : newId(), {
				treeId: wanted,
				formerIds: formerIds.filter((f) => f !== wanted),
				kind: kind.trim(),
				type: type.trim(),
				boughtDate,
				source: source.trim(),
				plantedDate,
				place: place.trim(),
				status,
				notes: notes.trim(),
			}),
		]);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form title={old ? `Edit ${old.treeId}` : 'Add tree'} back={old ? `/trees/${id}` : '/trees'} {save}>
		<div class="pair">
			<label class="field">
				Tree ID
				<input bind:value={treeId} required maxlength="20" autocapitalize="characters" autocomplete="off" />
			</label>
			<label class="field">
				Status
				<select bind:value={status}>
					{#each statuses as s (s)}<option>{s}</option>{/each}
				</select>
			</label>
		</div>
		{#if status === 'dead'}
			<p class="soft">A dead tree keeps its history, and its jobs stop.</p>
		{/if}
		<label class="field">Kind <input bind:value={kind} list="kinds" required maxlength="100" /></label>
		<label class="field">Type <input bind:value={type} list="types" maxlength="200" /></label>
		<div class="pair">
			<label class="field">Bought on <input type="date" bind:value={boughtDate} /></label>
			<label class="field">Planted on <input type="date" bind:value={plantedDate} /></label>
		</div>
		<label class="field">Bought from <input bind:value={source} list="sources" maxlength="200" /></label>
		<label class="field">Place in the garden <input bind:value={place} maxlength="200" /></label>
		<label class="field">Notes <textarea bind:value={notes}></textarea></label>
	</Form>
	<datalist id="kinds">
		{#each known('kind') as k (k)}<option value={k}></option>{/each}
	</datalist>
	<datalist id="types">
		{#each known('type') as k (k)}<option value={k}></option>{/each}
	</datalist>
	<datalist id="sources">
		{#each known('source') as k (k)}<option value={k}></option>{/each}
	</datalist>
{/if}
