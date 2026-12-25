<script lang="ts">
	import { untrack } from 'svelte';
	import Choices from '../components/Choices.svelte';
	import Form, { InputError } from '../components/Form.svelte';
	import NumberField from '../components/NumberField.svelte';
	import PhotoPicker from '../components/PhotoPicker.svelte';
	import PhotoStrip from '../components/PhotoStrip.svelte';
	import PropertyField from '../components/PropertyField.svelte';
	import TreePicker from '../components/TreePicker.svelte';
	import { inputUnits } from '../lib/amounts.ts';
	import { app } from '../lib/app.svelte.ts';
	import { categories } from '../lib/categories.ts';
	import { newId, put, remove } from '../lib/model.ts';
	import type { NewPhoto } from '../lib/photos.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('purchases', id);

	let property = $state(old?.property ?? (app.several ? app.property : app.propertyFor()));
	let date = $state(old ? old.date : app.today);
	let dateUnknown = $state(old?.date === '');
	let item = $state(old?.item ?? '');
	let details = $state(old?.details ?? '');
	let quantity = $state<number | null>(old?.quantity ?? null);
	let unit = $state(old?.unit ?? '');
	let unitPrice = $state<number | null>(old?.unitPriceCents == null ? null : old.unitPriceCents / 100);
	let total = $state<number | null>(old ? old.totalCents / 100 : null);
	let category = $state(old?.category ?? '');
	let place = $state(old?.place ?? '');
	let receipt = $state(old?.receipt ?? '');
	let trees = $state(old?.trees ?? []);
	let material = $state(old?.material ?? '');
	let materialAmount = $state<number | null>(old?.materialAmount ?? null);
	// It is kept where it is for, until the owner says otherwise.
	let chosenPlace = $state(old?.keptAt);
	const keptAt = $derived(app.propertyFor(chosenPlace ?? property));
	let photos = $state.raw<NewPhoto[]>([]);

	const saved = $derived(app.garden.photos.filter((p) => p.data.purchase === id));
	const bought = $derived(app.find('materials', material));
	const materialUnit = $derived(bought?.unit);
	const materials = $derived(
		[...app.garden.materials].sort((a, b) => a.data.name.localeCompare(b.data.name)),
	);
	const purchases = $derived(app.garden.purchases.map((p) => p.data));

	// The total follows the quantity and the unit price once one of them changes.
	const product = () =>
		quantity === null || unitPrice === null ? null : Math.round(quantity * unitPrice * 100) / 100;
	let calculated = untrack(product);
	$effect(() => {
		const now = product();
		if (now !== null && now !== calculated) total = now;
		calculated = now;
	});

	function changeProperty() {
		if (property) trees = trees.filter((t) => app.propertyOf(t) === property);
	}

	const cents = (rupees: number) => Math.round(rupees * 100);

	async function save() {
		if (total === null) throw new InputError('Say how much it cost in total.');
		const createdAt = new Date().toISOString();
		const purchaseId = old ? id : newId();
		await app.save(
			[
				put('purchases', purchaseId, {
					property,
					date: dateUnknown ? '' : date,
					item: item.trim(),
					details: details.trim(),
					quantity,
					unit: unit.trim(),
					unitPriceCents: unitPrice === null ? null : cents(unitPrice),
					totalCents: cents(total),
					category: category.trim(),
					place: place.trim(),
					receipt: receipt.trim(),
					trees: [...trees],
					material,
					materialAmount: material ? materialAmount : null,
					...(bought?.separate ? { keptAt } : {}),
					createdAt: old?.createdAt ?? createdAt,
				}),
				...photos.map((p) =>
					put('photos', p.stored.id, { date: p.date, note: '', purchase: purchaseId, createdAt }),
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
		title={old ? 'Edit purchase' : 'Add purchase'}
		back="/purchases"
		{save}
		remove={old && (() => app.save([remove('purchases', id)]))}
		removeQuestion="Delete this purchase and its receipt photos? It also leaves the event log."
	>
		<PropertyField
			bind:value={property}
			label="For property"
			none="All properties"
			onchange={changeProperty}
		/>
		<label class="field">Item <input bind:value={item} list="items" required maxlength="200" /></label>
		<label class="field">
			Date
			<input type="date" bind:value={date} max={app.today} disabled={dateUnknown} required={!dateUnknown} />
		</label>
		<label class="check"><input type="checkbox" bind:checked={dateUnknown} /> The date is not known</label>
		<div class="pair">
			<NumberField label="Quantity" bind:value={quantity} />
			<label class="field">
				Unit <input bind:value={unit} list="units" placeholder="kg, bag, h" maxlength="50" />
			</label>
		</div>
		<div class="pair">
			<NumberField label="Unit price (LKR)" bind:value={unitPrice} />
			<NumberField label="Total (LKR)" bind:value={total} required />
		</div>
		<label class="field">
			Category
			<input bind:value={category} list="categories" required maxlength="100" />
		</label>
		<label class="field">
			Adds to material
			<select bind:value={material}>
				<option value="">Nothing, it is not used up on the trees</option>
				{#each materials as m (m.id)}<option value={m.id}>{m.data.name}</option>{/each}
			</select>
		</label>
		{#if materialUnit}
			{#key material}
				<NumberField
					label="How much of it in total"
					bind:value={materialAmount}
					units={inputUnits[materialUnit]}
					required
				/>
			{/key}
			{#if bought?.separate}
				<PropertyField bind:value={() => keptAt, (v) => (chosenPlace = v)} label="Kept at" />
			{/if}
		{:else}
			<p class="small soft">A new material is added under <a href="/materials/new">Materials in hand</a>.</p>
		{/if}
		<label class="field">Bought at <input bind:value={place} list="places" maxlength="200" /></label>
		<label class="field">
			Receipt number <input bind:value={receipt} maxlength="100" autocomplete="off" />
		</label>
		{#if saved.length > 0}<PhotoStrip photos={saved} editable />{/if}
		<PhotoPicker label="Receipt photos" bind:photos />
		<label class="field">Details <textarea bind:value={details}></textarea></label>
		<TreePicker
			bind:selected={trees}
			{property}
			label="For these trees"
			hint="Only if you want it on their pages."
		/>
	</Form>
	<Choices id="items" values={purchases.map((p) => p.item)} />
	<Choices id="places" values={purchases.map((p) => p.place)} />
	<Choices id="units" values={purchases.map((p) => p.unit)} />
	<Choices id="categories" values={[...categories, ...purchases.map((p) => p.category)]} />
{/if}
