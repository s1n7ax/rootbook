<script lang="ts">
	import { untrack } from 'svelte';
	import { readNumber } from '../lib/amounts.ts';

	let {
		label,
		hint = '',
		value = $bindable(),
		required = false,
		whole = false,
		units = [],
	}: {
		label: string;
		hint?: string;
		value: number | null;
		required?: boolean;
		whole?: boolean;
		/** Units to choose from, with their size in the unit of `value`. */
		units?: { label: string; size: number }[];
	} = $props();

	const round = (n: number) => Math.round(n * 1000) / 1000;
	const first = untrack(() => {
		const fits = value === null ? undefined : units.findLast((u) => value! >= u.size);
		const size = (fits ?? units.at(-1))?.size ?? 1;
		return { size, text: value === null ? '' : String(round(value / size)) };
	});
	let size = $state(first.size);
	let text = $state(first.text);

	function typed(): number | null {
		const n = readNumber(text);
		return n === null ? null : round(n * size);
	}
	function read() {
		value = typed();
	}
	// The form may set the value itself, as the purchase form does with the total.
	$effect(() => {
		if (value !== null && value !== typed()) text = String(round(value / size));
	});
</script>

<label class="field">
	{label}
	{#if hint}<span class="hint soft small">{hint}</span>{/if}
	<span class="input">
		<input
			aria-label={label}
			value={text}
			oninput={(e) => {
				text = e.currentTarget.value;
				read();
			}}
			{required}
			inputmode={whole ? 'numeric' : 'decimal'}
			pattern={whole ? '\\d+' : '[\\d, ]*\\.?\\d+'}
			title={whole ? 'A whole number' : 'A number'}
			autocomplete="off"
		/>
		{#if units.length > 1}
			<select
				aria-label="{label}: unit"
				onchange={(e) => {
					size = Number(e.currentTarget.value);
					read();
				}}
			>
				{#each units as u (u.label)}<option value={u.size} selected={u.size === size}>
						{u.label}
					</option>{/each}
			</select>
		{:else if units[0]}
			<span class="unit">{units[0].label}</span>
		{/if}
	</span>
</label>

<style>
	.input {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	select {
		width: auto;
		flex: none;
	}

	.unit {
		flex: none;
		font-weight: 450;
	}
</style>
