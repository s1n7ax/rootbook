<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import TreeTag from './TreeTag.svelte';

	let { ids }: { ids: string[] } = $props();
	const sorted = $derived(app.trees.filter((t) => ids.includes(t.id)));
</script>

<span class="row">
	{#each sorted as tree (tree.id)}<TreeTag id={tree.id} />{/each}
</span>

<style>
	.row {
		gap: 0.35rem;
	}
</style>
