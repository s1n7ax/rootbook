<script lang="ts">
	import Icon from '../components/Icon.svelte';
	import Page from '../components/Page.svelte';
	import { app } from '../lib/app.svelte.ts';

	const contacts = $derived([...app.garden.contacts].sort((a, b) => a.data.name.localeCompare(b.data.name)));
	const dial = (phone: string) => 'tel:' + phone.replace(/[^\d+*#]/g, '');
</script>

<Page title="Contacts" back="/more">
	{#snippet aside()}<a class="button" href="/contacts/new">Add contact</a>{/snippet}
	{#if contacts.length > 0}
		<ul class="list">
			{#each contacts as { id, data } (id)}
				<li>
					<div class="line">
						<div>
							<h2><a href="/contacts/{id}">{data.name}</a></h2>
							{#if data.role || data.place}
								<p class="soft">{[data.role, data.place].filter(Boolean).join(', ')}</p>
							{/if}
							{#if data.note}<p class="soft small pre">{data.note}</p>{/if}
						</div>
						{#if data.phone}
							<a class="button number" href={dial(data.phone)}><Icon name="phone" />{data.phone}</a>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<p>There are no contacts yet. Add the officers and shops you call about your trees.</p>
	{/if}
</Page>

<style>
	.line {
		display: flex !important;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem 1rem;
	}

	h2 a {
		color: inherit;
	}
</style>
