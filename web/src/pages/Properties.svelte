<script lang="ts">
	import Page from '../components/Page.svelte';
	import { app } from '../lib/app.svelte.ts';

	const count = (id: string) => app.trees.filter((t) => t.data.property === id).length;
</script>

<Page title="Properties" back="/more">
	{#snippet aside()}<a class="button" href="/properties/new">Add property</a>{/snippet}
	<ul class="list">
		{#each app.properties as { id, data } (id)}
			<li>
				<a href="/properties/{id}">
					<strong>{data.name}</strong>
					<span class="soft">{count(id) === 1 ? '1 tree' : `${count(id)} trees`}</span>
					{#if data.latitude === null}<span class="soft small">
							No location for the rain forecast yet
						</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
	<p class="soft">
		A property is a piece of land where your trees stand. Each one counts its own trees and has its own rain
		forecast. The fertilizer plan and the contacts are for all of them.
	</p>
</Page>

<style>
	a:not(.button) {
		display: grid !important;
	}
</style>
