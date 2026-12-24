<script lang="ts">
	import Form, { InputError } from '../components/Form.svelte';
	import NumberField from '../components/NumberField.svelte';
	import TreePicker from '../components/TreePicker.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { lastDone } from '../lib/due.ts';
	import { type Action, actions, type Interval, newId, put, remove } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// The form keeps what is typed, even when a sync brings a newer version.
	// svelte-ignore state_referenced_locally
	const old = app.find('jobs', id);
	const shown = app.jobs.find((j) => j.key === id)?.date ?? old?.date ?? '';

	let title = $state(old?.title ?? '');
	let action = $state<Action>(old?.action ?? 'Other');
	let trees = $state(old?.trees ?? []);
	let date = $state(shown);
	let repeats = $state(Boolean(old?.every));
	let n = $state<number | null>(old?.every?.n ?? 1);
	let unit = $state<Interval['unit']>(old?.every?.unit ?? 'week');
	let note = $state(old?.note ?? '');

	async function save() {
		if (!title.trim()) throw new InputError('Say what has to be done.');
		if (repeats && !n) throw new InputError('Say how often the job repeats.');
		// The date in the form replaces the one that counts from the last time it was
		// done, when it was changed or when nothing is counted any more.
		const moved = date !== shown || (Boolean(old?.every) && !repeats);
		const last = lastDone(app.garden.entries).get(id) ?? '';
		await app.save([
			put('jobs', old ? id : newId(), {
				title: title.trim(),
				action,
				trees: [...trees],
				date: moved ? date : (old?.date ?? ''),
				after: moved ? last : (old?.after ?? ''),
				every: repeats && n ? { n, unit } : null,
				note: note.trim(),
			}),
		]);
	}
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old ? 'Edit job' : 'Add job'}
		back="/"
		{save}
		remove={old && (() => app.save([remove('jobs', id)]))}
		removeQuestion="Delete this job? The entries that were made for it stay in the log."
	>
		<label class="field">What has to be done <input bind:value={title} required maxlength="200" /></label>
		<TreePicker bind:selected={trees} hint="Leave them all out for a job that is not about a tree." />
		<label class="field">
			Action
			<span class="hint soft small">What the log says when you mark the job done.</span>
			<select aria-label="Action" bind:value={action}>
				{#each actions as a (a)}<option>{a}</option>{/each}
			</select>
		</label>
		<label class="field">
			{old?.every ? 'Next date' : 'Date'}
			{#if !repeats}<span class="hint soft small">Without a date there is no reminder.</span>{/if}
			<input
				type="date"
				aria-label={old?.every ? 'Next date' : 'Date'}
				bind:value={date}
				required={repeats}
			/>
		</label>
		<label class="check"><input type="checkbox" bind:checked={repeats} /> It repeats</label>
		{#if repeats}
			<div class="pair">
				<NumberField label="Every" bind:value={n} whole required />
				<label class="field">
					<span class="soft small hint">counted from the day it was done</span>
					<select bind:value={unit} aria-label="Unit">
						<option value="day">days</option>
						<option value="week">weeks</option>
						<option value="month">months</option>
					</select>
				</label>
			</div>
		{/if}
		<label class="field">Note <textarea bind:value={note}></textarea></label>
	</Form>
{/if}
