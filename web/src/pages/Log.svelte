<script lang="ts">
	import LogList from '../components/LogList.svelte';
	import Page from '../components/Page.svelte';
	import PropertyChoice from '../components/PropertyChoice.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { eventLog } from '../lib/history.ts';

	const lines = $derived(eventLog(app.garden).filter((l) => app.shows(l.property, l.trees)));
</script>

<Page title="Event log">
	<PropertyChoice />
	{#if lines.length > 0}
		<LogList {lines} />
	{:else}
		<p>
			Nothing is in the log{app.property ? ' of this property' : ''} yet.
			<a href="/log/new">Add the first entry</a>
		</p>
	{/if}
</Page>
