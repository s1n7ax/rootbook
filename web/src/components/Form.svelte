<script lang="ts" module>
	/** Something in a form is not right. The message is shown next to the save button. */
	export class InputError extends Error {
		override name = 'InputError';
	}
</script>

<script lang="ts">
	import { setContext, type Snippet } from 'svelte';
	import { router } from '../lib/router.svelte.ts';
	import Page from './Page.svelte';

	let {
		title,
		back,
		save,
		saveLabel = 'Save',
		remove,
		removeQuestion = '',
		children,
	}: {
		title: string;
		back: string;
		/** Saves the form. It throws an InputError when something is not right. */
		save: () => Promise<void>;
		saveLabel?: string;
		remove?: () => Promise<void>;
		removeQuestion?: string;
		children: Snippet;
	} = $props();

	/** Whether a part of the form still prepares something, such as a photo. */
	const parts = $state({ preparing: false });
	setContext('form', parts);

	let busy = $state(false);
	let asking = $state(false);
	let error = $state('');

	async function run(work: () => Promise<void>, after: () => void) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			await work();
			after();
		} catch (err) {
			console.warn('the form was not saved', err);
			error =
				err instanceof InputError ? err.message : 'This device could not save it. It may be out of space.';
			busy = false;
		}
	}
</script>

<Page {title} {back}>
	<form
		class="stack"
		onsubmit={(e) => {
			e.preventDefault();
			void run(save, () => router.back(back));
		}}
	>
		{@render children()}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button class="primary" disabled={busy || parts.preparing}>{saveLabel}</button>
	</form>
	{#if remove}
		{#if asking}
			<div class="stack" role="group" aria-label="Confirm">
				<p>{removeQuestion}</p>
				<div class="row">
					<button class="danger" onclick={() => run(remove, () => router.go(back))}>Delete</button>
					<button onclick={() => (asking = false)}>Keep it</button>
				</div>
			</div>
		{:else}
			<div><button class="plain danger" onclick={() => (asking = true)}>Delete</button></div>
		{/if}
	{/if}
</Page>
