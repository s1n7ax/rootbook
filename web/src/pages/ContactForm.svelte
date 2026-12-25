<script lang="ts">
	import Form from '../components/Form.svelte';
	import { app } from '../lib/app.svelte.ts';
	import { newId, put, remove } from '../lib/model.ts';
	import NotFound from './NotFound.svelte';

	let { id }: { id: string } = $props();
	// svelte-ignore state_referenced_locally
	const old = app.find('contacts', id);
	let contact = $state(old ? { ...old } : { name: '', role: '', place: '', phone: '', note: '' });

	const save = () => app.save([put('contacts', old ? id : newId(), $state.snapshot(contact))]);
</script>

{#if !old && id !== 'new'}
	<NotFound />
{:else}
	<Form
		title={old ? 'Edit contact' : 'Add contact'}
		back="/contacts"
		{save}
		remove={old && (() => app.save([remove('contacts', id)]))}
		removeQuestion="Delete this contact?"
	>
		<label class="field">
			Name <input bind:value={contact.name} required maxlength="100" autocomplete="off" />
		</label>
		<label class="field">Role <input bind:value={contact.role} maxlength="200" /></label>
		<label class="field">Place <input bind:value={contact.place} maxlength="200" /></label>
		<label class="field">
			Phone number
			<input type="tel" bind:value={contact.phone} maxlength="50" autocomplete="off" />
		</label>
		<label class="field">Note <textarea bind:value={contact.note}></textarea></label>
	</Form>
{/if}
