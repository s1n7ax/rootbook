<script lang="ts">
	import { loadPhoto } from '../lib/app.svelte.ts';

	let { id, alt }: { id: string; alt: string } = $props();
	let url = $state('');
	let missing = $state(false);

	$effect(() => {
		let gone = false;
		loadPhoto(id)
			.then((blob) => {
				if (!gone) url = URL.createObjectURL(blob);
			})
			.catch((err) => {
				console.info('a photo is not on this device', err);
				missing = true;
			});
		return () => {
			gone = true;
			URL.revokeObjectURL(url);
		};
	});
</script>

{#if url}
	<img src={url} {alt} />
{:else}
	<span>{missing ? 'Not on this device yet' : ''}</span>
{/if}

<style>
	img,
	span {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: inherit;
	}

	span {
		display: grid;
		place-content: center;
		padding: 0.5rem;
		background: var(--line);
		color: var(--soft);
		font-size: 0.85rem;
		text-align: center;
	}
</style>
