<script lang="ts">
	import { getContext } from 'svelte';
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { type NewPhoto, prepare, UnreadablePictureError } from '../lib/photos.ts';
	import Icon from './Icon.svelte';

	let {
		photos = $bindable(),
		label = 'Photos',
		onadd,
	}: { photos: NewPhoto[]; label?: string; onadd?: () => Promise<void> } = $props();

	/** The form around it, which must not be saved without the photos. */
	const form = getContext<{ preparing: boolean } | undefined>('form');
	let busy = $state(false);
	let error = $state('');

	async function choose(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		busy = true;
		if (form) form.preparing = true;
		error = '';
		try {
			for (const file of input.files ?? []) photos = [...photos, await prepare(file, app.settings.timeZone)];
			await onadd?.();
		} catch (err) {
			console.warn('a photo was not added', err);
			error =
				err instanceof UnreadablePictureError
					? err.message
					: 'This device could not save the photo. It may be out of space.';
		}
		input.value = '';
		busy = false;
		if (form) form.preparing = false;
	}

	const preview = (photo: NewPhoto) => (node: HTMLImageElement) => {
		const url = URL.createObjectURL(new Blob([photo.stored.bytes], { type: photo.stored.type }));
		node.src = url;
		return () => URL.revokeObjectURL(url);
	};
</script>

<div class="field">
	{label}
	{#if photos.length > 0}
		<ul class="row">
			{#each photos as photo (photo.stored.id)}
				<li>
					<img alt="New, taken {show(photo.date)}" {@attach preview(photo)} />
					<button type="button" class="plain" onclick={() => (photos = photos.filter((p) => p !== photo))}>
						Remove
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<label class={['button', { busy }]}>
		<Icon name="camera" />
		{busy ? 'Preparing…' : 'Add photos'}
		<input type="file" accept="image/*" multiple disabled={busy} onchange={choose} />
	</label>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
	label {
		position: relative;
		justify-self: start;
	}

	label:focus-within {
		outline: 3px solid var(--rain);
		outline-offset: 2px;
	}

	input {
		position: absolute;
		inset: 0;
		width: 100%;
		opacity: 0;
		cursor: pointer;
	}

	img {
		display: block;
		width: 6.5rem;
		height: 6.5rem;
		object-fit: cover;
		border-radius: 0.6rem;
	}

	li {
		display: grid;
		justify-items: center;
	}
</style>
