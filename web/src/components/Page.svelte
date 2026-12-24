<script lang="ts">
	import type { Snippet } from 'svelte';
	import { router } from '../lib/router.svelte.ts';
	import Icon from './Icon.svelte';

	let {
		title,
		back,
		heading,
		aside,
		children,
	}: {
		title: string;
		back?: string;
		/** Shown instead of the title's text. */
		heading?: Snippet;
		aside?: Snippet;
		children: Snippet;
	} = $props();
</script>

<svelte:head><title>{title} | Rootbook</title></svelte:head>

<header>
	{#if back}
		<button class="plain" type="button" aria-label="Back" onclick={() => router.back(back)}>
			<Icon name="back" />
		</button>
	{/if}
	<h1>
		{#if heading}{@render heading()}{:else}{title}{/if}
	</h1>
	{@render aside?.()}
</header>
<div class="body">{@render children()}</div>

<style>
	header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 2.75rem;
		margin-bottom: 1rem;
	}

	h1 {
		flex: 1;
		min-width: 0;
	}

	button {
		margin-left: -0.5rem;
	}

	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
	}
</style>
