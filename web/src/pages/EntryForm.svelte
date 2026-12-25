<script lang="ts">
	import Form, { InputError } from '../components/Form.svelte';
	import MaterialUse, { emptyUse, readUses, type TypedUse } from '../components/MaterialUse.svelte';
	import NumberField from '../components/NumberField.svelte';
	import PhotoPicker from '../components/PhotoPicker.svelte';
	import PhotoStrip from '../components/PhotoStrip.svelte';
	import PropertyField from '../components/PropertyField.svelte';
	import TreePicker from '../components/TreePicker.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { type Action, actions, type Entry, type Measure, newId, put, remove } from '../lib/model.ts';
	import type { NewPhoto } from '../lib/photos.ts';
	import { router } from '../lib/router.svelte.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('entries', id);
	// The job this entry finishes, when "Done" was tapped on one.
	const job = app.jobs.find((j) => j.key === router.query.get('job'));
	const ownJob = job && app.find('jobs', job.key);
	const asked = router.query.get('action') as Action | null;

	let date = $state(old?.date ?? app.today);
	let action = $state<Action>(
		old?.action ??
			ownJob?.action ??
			(job ? 'Fertilizer' : asked && actions.includes(asked) ? asked : 'Watering'),
	);
	let trees = $state(old?.trees ?? job?.trees ?? router.query.getAll('tree'));
	// Only an entry for a job without trees may be for no property.
	const treeless = old ? old.trees.length === 0 : job?.trees.length === 0;
	// svelte-ignore state_referenced_locally
	let property = $state(
		treeless
			? ((old ?? job)?.property ?? '')
			: app.propertyFor(old?.property ?? job?.property ?? app.propertyOf(trees[0])),
	);
	let details = $state(old?.details ?? ownJob?.title ?? '');
	let how = $state(old?.how ?? '');
	let uses = $state<TypedUse[]>(
		old?.uses?.map((u) => ({ ...emptyUse(), ...u, unknown: u.perTree === null })) ??
			(job?.material ? [{ ...emptyUse(), material: job.material, perTree: job.amount }] : []),
	);
	let measures = $state<Record<string, Measure>>(structuredClone(old?.measures ?? {}));
	let photos = $state.raw<NewPhoto[]>([]);
	const saved = $derived(app.garden.photos.filter((p) => p.data.entry === id));

	$effect.pre(() => {
		if (action === 'Fertilizer' && uses.length === 0) uses.push(emptyUse());
		for (const tree of trees) measures[tree] ??= { heightCm: null, leaves: null };
	});

	/** An entry is for the trees of one property. */
	function changeProperty() {
		trees = trees.filter((t) => app.propertyOf(t) === property);
	}

	async function save() {
		const finishes = old?.job ?? (ownJob ? job?.key : undefined);
		if (trees.length === 0 && !finishes) throw new InputError('Choose at least one tree.');
		const typed = uses.filter((u) => u.material);
		const where = trees.length > 0 || !app.several ? app.propertyFor(property) : property;
		const apart = typed.map((u) => app.find('materials', u.material)).find((m) => m?.separate);
		if (apart && !where)
			throw new InputError(
				`Each property has its own ${apart.name}. Choose the property where it was taken from.`,
			);
		const { uses: read, ops } = readUses(typed, action === 'Fertilizer', newId);
		const createdAt = new Date().toISOString();
		const entry: Entry = {
			date,
			property: where,
			trees: [...trees],
			action,
			details: details.trim(),
			createdAt: old?.createdAt ?? createdAt,
		};
		if (read.length > 0) entry.uses = read;
		if (action === 'Fertilizer' && how.trim()) entry.how = how.trim();
		if (finishes) entry.job = finishes;
		if (action === 'Measured') {
			const measured = trees
				.map((t) => [t, $state.snapshot(measures[t])!] as const)
				.filter(([, m]) => m.heightCm !== null || m.leaves !== null);
			if (measured.length === 0) throw new InputError('Type at least one height or number of leaves.');
			entry.measures = Object.fromEntries(measured);
		}
		const entryId = old ? id : newId();
		await app.save(
			[
				...ops,
				put('entries', entryId, entry),
				...photos.map((p) =>
					put('photos', p.stored.id, { date: p.date, note: '', entry: entryId, createdAt }),
				),
			],
			photos.map((p) => p.stored),
		);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old ? 'Edit entry' : job ? `Done: ${job.title}` : 'Add entry'}
		back={job ? '/' : '/log'}
		{save}
		remove={old && (() => app.save([remove('entries', id)]))}
		removeQuestion={old?.job
			? 'Delete this entry and its photos? The job it finished will be due again.'
			: 'Delete this entry and its photos?'}
	>
		<div class="pair">
			<label class="field">Date <input type="date" bind:value={date} max={app.today} required /></label>
			<label class="field">
				Action
				<select bind:value={action}>
					{#each actions as a (a)}<option>{a}</option>{/each}
				</select>
			</label>
		</div>
		{#if action === 'Bought' && !old}
			<p>
				A purchase is in the log by itself, with its price and receipt.
				<a href="/purchases/new">Add a purchase instead</a>
			</p>
		{/if}
		<PropertyField bind:value={property} none={treeless ? 'No property' : ''} onchange={changeProperty} />
		{#if property || !app.several}<TreePicker bind:selected={trees} {property} />{/if}

		{#if action === 'Measured'}
			{#each app.trees.filter((t) => trees.includes(t.id)) as tree (tree.id)}
				<fieldset>
					<legend>{tree.data.treeId}</legend>
					<div class="pair">
						<NumberField
							label="Height"
							units={[{ label: 'cm', size: 1 }]}
							bind:value={measures[tree.id]!.heightCm}
						/>
						<NumberField label="Leaves" whole bind:value={measures[tree.id]!.leaves} />
					</div>
				</fieldset>
			{/each}
		{/if}

		{#each uses as _, i (i)}
			<MaterialUse
				bind:use={uses[i]!}
				fertilizer={action === 'Fertilizer'}
				onremove={action === 'Fertilizer' && uses.length === 1 ? undefined : () => uses.splice(i, 1)}
			/>
		{/each}
		{#if action === 'Fertilizer'}
			<label class="field">
				How it was applied
				<input bind:value={how} placeholder="In a ring around the tree, then covered" />
			</label>
		{/if}
		{#if action !== 'Measured' && action !== 'Bought'}
			<div>
				<button type="button" onclick={() => uses.push(emptyUse())}>
					{action === 'Fertilizer' ? 'Add another fertilizer' : 'Add a material that was used'}
				</button>
			</div>
		{/if}

		<label class="field">Details <textarea bind:value={details}></textarea></label>
		{#if saved.length > 0}<PhotoStrip photos={saved} editable />{/if}
		<PhotoPicker bind:photos />
	</Form>
{/if}

<style>
	legend {
		padding: 0;
		margin-bottom: 0.25rem;
		font-weight: 750;
	}
</style>
