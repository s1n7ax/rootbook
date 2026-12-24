<script lang="ts">
	/** What a text field offers while typing. The field names it in its `list`. */
	let { id, values }: { id: string; values: string[] } = $props();
</script>

<datalist {id}>
	{#each new Set(values.filter(Boolean)) as value (value)}<option {value}></option>{/each}
</datalist>
