<script lang="ts">
	import { show } from '../lib/dates.ts';
	import type { LogLine } from '../lib/history.ts';
	import LogItem from './LogItem.svelte';

	let { lines, tree }: { lines: LogLine[]; tree?: string } = $props();

	const days = $derived.by(() => {
		const all: { date: string; lines: LogLine[] }[] = [];
		for (const line of lines) {
			if (all.at(-1)?.date !== line.date) all.push({ date: line.date, lines: [] });
			all.at(-1)!.lines.push(line);
		}
		return all;
	});
</script>

{#each days as day (day.date)}
	<section>
		<h2>{day.date ? show(day.date) : 'Date not known'}</h2>
		<ul class="list">
			{#each day.lines as line (line.id)}<LogItem {line} {tree} />{/each}
		</ul>
	</section>
{/each}

<style>
	h2 {
		margin-bottom: 0.4rem;
	}
</style>
