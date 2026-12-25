<script lang="ts">
	import type { Interval } from '../lib/model.ts';
	import NumberField from './NumberField.svelte';

	let { n = $bindable(), unit = $bindable() }: { n: number | null; unit: Interval['unit'] } = $props();
</script>

<div class="pair">
	<NumberField label="Every" bind:value={n} whole required />
	<label class="field">
		Unit
		<select bind:value={unit}>
			<option value="day">days</option>
			<option value="week">weeks</option>
			<option value="month">months</option>
		</select>
	</label>
</div>
