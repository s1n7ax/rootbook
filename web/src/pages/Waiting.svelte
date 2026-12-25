<script lang="ts">
	import Page from '../components/Page.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { discard, type Queued, retryRefused } from '../lib/db.ts';
	import type { Contact, Entry, Job, Material, Op, Purchase, Tree } from '../lib/model.ts';

	const names: Record<Op['collection'], [string, string?]> = {
		properties: ['Property', '/properties/{id}'],
		trees: ['Tree', '/trees/{id}/edit'],
		entries: ['Entry', '/log/{id}'],
		jobs: ['Job', '/jobs/{id}'],
		plan: ['Plan row', '/plan/{id}'],
		postponements: ['Postponed job'],
		purchases: ['Purchase', '/purchases/{id}'],
		materials: ['Material', '/materials/{id}'],
		counts: ['Count'],
		contacts: ['Contact', '/contacts/{id}'],
		photos: ['Photo'],
		settings: ['Settings', '/settings'],
	};

	function describe(op: Op): string {
		const data = (op.data ?? {}) as Partial<Tree & Entry & Job & Purchase & Material & Contact>;
		const what = data.treeId ?? data.action ?? data.title ?? data.item ?? data.name ?? '';
		return `${op.delete ? 'Deleted: ' : ''}${names[op.collection][0]}${what ? ` ${what}` : ''}`;
	}

	/** Where the owner can correct a refused change. */
	function form(change: Queued): string | undefined {
		const op = change.ops.find((o) => !o.delete && names[o.collection][1]);
		return op && names[op.collection][1]!.replace('{id}', op.id);
	}

	async function retry() {
		await retryRefused();
		await app.sync();
	}

	async function drop(change: Queued) {
		await discard(change.n);
		await app.refresh();
		await app.sync();
	}
</script>

<Page title="Waiting to be sent" back="/more">
	{#if app.queue.length > 0}
		<ul class="list">
			{#each app.queue as change (change.n)}
				<li>
					<div class="line stack">
						<p>{change.ops.map(describe).join(', ')}</p>
						{#if change.refused}
							<p class="error">{change.refused}</p>
							<div class="row">
								{#if form(change)}<a class="button primary" href={form(change)}>Correct it</a>{/if}
								<button class="danger" onclick={() => drop(change)}>Throw it away</button>
							</div>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
		<div>
			<button onclick={retry} disabled={app.syncState === 'busy'}>
				{app.syncState === 'busy' ? 'Sending…' : 'Send now'}
			</button>
		</div>
	{:else}
		<p>Everything on this device was sent.</p>
	{/if}
	{#if app.syncState === 'offline'}
		<p class="soft">
			Rootbook cannot be reached from here. The changes are sent when it can, while the app is open.
		</p>
	{/if}
</Page>

<style>
	.line {
		display: grid !important;
		gap: 0.6rem;
	}
</style>
