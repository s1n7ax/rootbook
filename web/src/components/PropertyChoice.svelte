<script lang="ts">
	import { app } from '../lib/app.svelte.ts';

	/** Asks which property the list below shows. With only one there is nothing to ask. */
</script>

{#if app.several}
	<label>
		<span>Show</span>
		<select value={app.property} onchange={(e) => app.choose(e.currentTarget.value)}>
			<option value="">All properties</option>
			{#each app.properties as p (p.id)}<option value={p.id}>{p.data.name}</option>{/each}
		</select>
	</label>
{/if}

<style>
	label {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		font-weight: 650;
	}

	span {
		flex: none;
	}
</style>
