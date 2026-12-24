<script lang="ts">
	import Choices from '../components/Choices.svelte';
	import Form, { InputError } from '../components/Form.svelte';
	import PropertyField from '../components/PropertyField.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { type Former, newId, put, type Status, statuses } from '../lib/model.ts';
	import { isTaken, splitJobs, suggestTreeId } from '../lib/trees.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('trees', id);

	let property = $state(app.propertyFor(old?.property));
	let kind = $state(
		old?.kind ?? app.trees.findLast((t) => app.shows(t.data.property))?.data.kind ?? 'Coconut',
	);
	// The ID follows the kind and the property until the owner types another one.
	let typedId = $state<string>();
	const treeId = $derived(typedId ?? suggestTreeId(app.garden.trees, id, property, kind));
	const moved = $derived(old !== undefined && property !== old.property);
	let type = $state(old?.type ?? '');
	let boughtDate = $state(old?.boughtDate ?? '');
	let source = $state(old?.source ?? '');
	let plantedDate = $state(old?.plantedDate ?? '');
	let place = $state(old?.place ?? '');
	let status = $state<Status>(old?.status ?? 'in polybag');
	let notes = $state(old?.notes ?? '');

	async function save() {
		const wanted = treeId.trim().replace(/\s+/g, ' ');
		if (isTaken(app.garden.trees, id, property, wanted)) {
			const where = app.several ? ` in ${app.propertyName(property)}` : '';
			throw new InputError(
				`${wanted} is already used${where}, and an ID is never used twice. Choose another one.`,
			);
		}
		const former: Former[] = [...(old?.former ?? [])];
		if (old && (moved || wanted !== old.treeId)) former.push({ property: old.property, treeId: old.treeId });
		await app.save([
			...(moved ? splitJobs(app.garden.jobs, app.jobs, id) : []),
			put('trees', old ? id : newId(), {
				property,
				treeId: wanted,
				former: former.filter((f) => f.property !== property || f.treeId !== wanted),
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
		<PropertyField bind:value={property} />
		{#if moved}
			<p class="soft">
				Its history, photos and jobs go with it.
				{#if old && isTaken(app.garden.trees, id, property, old.treeId)}
					{old.treeId} was already used there, so it needs another ID.
				{/if}
			</p>
		{/if}
		<label class="field">Kind <input bind:value={kind} list="kinds" required maxlength="100" /></label>
		<div class="pair">
			<label class="field">
				Tree ID
				<input
					bind:value={() => treeId, (v) => (typedId = v)}
					required
					maxlength="120"
					autocapitalize="sentences"
					autocomplete="off"
				/>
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
		<label class="field">Type <input bind:value={type} list="types" maxlength="200" /></label>
		<div class="pair">
			<label class="field">Bought on <input type="date" bind:value={boughtDate} /></label>
			<label class="field">Planted on <input type="date" bind:value={plantedDate} /></label>
		</div>
		<label class="field">Bought from <input bind:value={source} list="sources" maxlength="200" /></label>
		<label class="field">Place in the garden <input bind:value={place} maxlength="200" /></label>
		<label class="field">Notes <textarea bind:value={notes}></textarea></label>
	</Form>
	<Choices id="kinds" values={app.trees.map((t) => t.data.kind)} />
	<Choices id="types" values={app.trees.map((t) => t.data.type)} />
	<Choices id="sources" values={app.trees.map((t) => t.data.source)} />
{/if}
