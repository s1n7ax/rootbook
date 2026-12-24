<script lang="ts">
	import { app } from '../lib/app.svelte.ts';

	let { id, large = false }: { id: string; large?: boolean } = $props();
</script>

<span class={['tag', { large }]}><i></i>{app.treeIdOf(id)}</span>

<style>
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 0.35em;
		padding: 0.12em 0.55em 0.12em 0.95em;
		background: var(--tag);
		color: var(--ink);
		font-size: 0.92rem;
		font-weight: 750;
		letter-spacing: 0.01em;
		white-space: nowrap;
		clip-path: polygon(0.62em 0, 100% 0, 100% 100%, 0.62em 100%, 0 50%);
	}

	.large {
		font-size: 1.75rem;
	}

	/* The hole the tag hangs from. */
	i {
		width: 0.34em;
		height: 0.34em;
		margin-left: -0.3em;
		border-radius: 50%;
		background: var(--ink);
	}
</style>
