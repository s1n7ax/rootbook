<script lang="ts">
	import { app } from '../lib/app.svelte.ts';
	import { OfflineError, RefusedError } from '../lib/sync.ts';

	let password = $state('');
	let error = $state('');
	let busy = $state(false);

	async function signIn(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await app.signIn(password);
		} catch (err) {
			console.warn('signing in failed', err);
			const known = err instanceof RefusedError || err instanceof OfflineError;
			error = known
				? err.message
				: 'This browser cannot keep the records. A private window may be the reason.';
		}
		busy = false;
	}
</script>

<svelte:head><title>Sign in | Rootbook</title></svelte:head>

<main>
	<form class="stack" onsubmit={signIn}>
		<img src="/icon.svg" alt="" width="72" height="72" />
		<h1>Rootbook</h1>
		<!-- Password managers want to know whose password it is. -->
		<input hidden autocomplete="username" value="rootbook" />
		<label class="field">
			Password
			<input type="password" bind:value={password} autocomplete="current-password" required />
		</label>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button class="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
	</form>
</main>

<style>
	main {
		display: grid;
		min-height: 100dvh;
		padding: 1.25rem;
		place-items: center;
	}

	form {
		width: min(100%, 22rem);
	}
</style>
