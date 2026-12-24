<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import TreeTag from './TreeTag.svelte';

	/** `property` says where it is when there are no trees. */
	let { ids, property = '' }: { ids: string[]; property?: string } = $props();
	const sorted = $derived(app.trees.filter((t) => ids.includes(t.id)));
	const places = $derived(
		sorted.length > 0 ? [...new Set(sorted.map((t) => t.data.property))] : property ? [property] : [],
	);
	// The name is only left out where everything is from the one property that is shown.
	const named = $derived(app.several && places.some((p) => p !== app.property));
</script>

{#if sorted.length > 0 || named}
	<span class="row">
		{#each places as place (place)}
			{#if named}<span class="place">{app.propertyName(place)}</span>{/if}
			{#each sorted.filter((t) => t.data.property === place) as tree (tree.id)}<TreeTag id={tree.id} />{/each}
		{/each}
	</span>
{/if}

<style>
	.row {
		gap: 0.35rem;
	}

	.place {
		font-weight: 650;
	}
</style>
