<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import { show } from '../lib/dates.ts';
	import { type Item, type Photo as PhotoRecord, remove } from '../lib/model.ts';
	import Photo from './Photo.svelte';

	/** `editable` lets the owner delete a photo from its large view. */
	let { photos, editable = false }: { photos: Item<PhotoRecord>[]; editable?: boolean } = $props();

	let dialog = $state<HTMLDialogElement>();
	let open = $state.raw<Item<PhotoRecord>>();
	let asking = $state(false);
	const name = (p: PhotoRecord) => p.note || `Photo of ${show(p.date)}`;

	function view(photo: Item<PhotoRecord>) {
		open = photo;
		asking = false;
		dialog?.showModal();
	}

	async function removePhoto(id: string) {
		dialog?.close();
		await app.save([remove('photos', id)]);
	}
</script>

<ul>
	{#each photos as photo (photo.id)}
		<li>
			<button type="button" aria-label="Open: {name(photo.data)}" onclick={() => view(photo)}>
				<Photo id={photo.id} alt={name(photo.data)} />
			</button>
			<p class="small">
				{show(photo.data.date)}{#if app.isWaiting('photos', photo.id)}<br />Waiting to be sent{/if}
			</p>
		</li>
	{/each}
</ul>

<dialog bind:this={dialog} aria-label="Photo" onclose={() => (open = undefined)}>
	{#if open}
		<div class="picture"><Photo id={open.id} alt={name(open.data)} /></div>
		<div class="row">
			<p>
				{show(open.data.date)}{#if open.data.note}. {open.data.note}{/if}
			</p>
			<span class="row">
				{#if editable && !asking}
					<button type="button" onclick={() => (asking = true)}>Delete</button>
				{:else if editable}
					<button type="button" class="danger" onclick={() => open && removePhoto(open.id)}>
						Delete this photo
					</button>
				{/if}
				<button type="button" class="primary" onclick={() => dialog?.close()}>Close</button>
			</span>
		</div>
	{/if}
</dialog>

<style>
	ul {
		display: flex;
		gap: 0.6rem;
		overflow-x: auto;
		padding: 0.2rem;
		margin: -0.2rem;
	}

	li {
		flex: none;
		width: 7.5rem;
	}

	li button {
		width: 7.5rem;
		height: 7.5rem;
		padding: 0;
		border: 0;
		overflow: hidden;
	}

	li p {
		color: var(--soft);
		line-height: 1.3;
	}

	dialog {
		width: 100dvw;
		max-width: none;
		height: 100dvh;
		max-height: none;
		padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
		border: 0;
		background: var(--ink);
		color: #fff;
	}

	dialog[open] {
		display: flex;
		flex-direction: column;
	}

	.picture {
		flex: 1;
		min-height: 0;
	}

	.picture :global(img) {
		object-fit: contain;
	}

	dialog > .row {
		justify-content: space-between;
		padding: 0.75rem 1rem;
	}
</style>
