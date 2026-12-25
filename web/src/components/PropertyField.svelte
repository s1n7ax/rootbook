<script lang="ts">
	import { app } from '../lib/app.svelte.ts';

	let {
		value = $bindable(),
		label = 'Property',
		none = '',
		onchange,
	}: {
		value: string;
		label?: string;
		/** What it says when no property is chosen. Without it, one has to be chosen. */
		none?: string;
		onchange?: () => void;
	} = $props();
</script>

{#if app.several}
	<label class="field">
		{label}
		<select bind:value {onchange} required={!none}>
			{#if none}<option value="">{none}</option>{/if}
			{#each app.properties as p (p.id)}<option value={p.id}>{p.data.name}</option>{/each}
		</select>
	</label>
{/if}
