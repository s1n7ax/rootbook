<script lang="ts">
	import type { Component } from 'svelte';
	import Icon from './components/Icon.svelte';
	import { app } from './lib/app.svelte.ts';
	import { renew } from './lib/push.ts';
	import { router } from './lib/router.svelte.ts';
	import ContactForm from './pages/ContactForm.svelte';
	import Contacts from './pages/Contacts.svelte';
	import Due from './pages/Due.svelte';
	import EntryForm from './pages/EntryForm.svelte';
	import JobForm from './pages/JobForm.svelte';
	import Log from './pages/Log.svelte';
	import MaterialForm from './pages/MaterialForm.svelte';
	import Materials from './pages/Materials.svelte';
	import More from './pages/More.svelte';
	import NotFound from './pages/NotFound.svelte';
	import Plan from './pages/Plan.svelte';
	import PlanForm from './pages/PlanForm.svelte';
	import Properties from './pages/Properties.svelte';
	import PropertyForm from './pages/PropertyForm.svelte';
	import PurchaseForm from './pages/PurchaseForm.svelte';
	import Purchases from './pages/Purchases.svelte';
	import Settings from './pages/Settings.svelte';
	import SignIn from './pages/SignIn.svelte';
	import TreeForm from './pages/TreeForm.svelte';
	import TreePage from './pages/TreePage.svelte';
	import Trees from './pages/Trees.svelte';
	import Waiting from './pages/Waiting.svelte';

	// Only the pages with an id in their address take it.
	const pages: [RegExp, Component<any>][] = [
		[/^\/$/, Due],
		[/^\/jobs\/([^/]+)$/, JobForm],
		[/^\/trees$/, Trees],
		[/^\/trees\/(new)$/, TreeForm],
		[/^\/trees\/([^/]+)$/, TreePage],
		[/^\/trees\/([^/]+)\/edit$/, TreeForm],
		[/^\/log$/, Log],
		[/^\/log\/([^/]+)$/, EntryForm],
		[/^\/more$/, More],
		[/^\/purchases$/, Purchases],
		[/^\/purchases\/([^/]+)$/, PurchaseForm],
		[/^\/materials$/, Materials],
		[/^\/materials\/([^/]+)$/, MaterialForm],
		[/^\/plan$/, Plan],
		[/^\/plan\/([^/]+)$/, PlanForm],
		[/^\/properties$/, Properties],
		[/^\/properties\/([^/]+)$/, PropertyForm],
		[/^\/contacts$/, Contacts],
		[/^\/contacts\/([^/]+)$/, ContactForm],
		[/^\/settings$/, Settings],
		[/^\/waiting$/, Waiting],
	];
	const page = $derived.by((): { component: Component<any>; id: string } => {
		for (const [pattern, component] of pages) {
			const match = pattern.exec(router.path);
			if (match) return { component, id: match[1] ?? '' };
		}
		return { component: NotFound, id: '' };
	});

	const tabs = [
		{ href: '/', label: 'Due', icon: 'due', under: ['/jobs'] },
		{ href: '/trees', label: 'Trees', icon: 'trees', under: ['/trees'] },
		{ href: '/log', label: 'Log', icon: 'log', under: ['/log'] },
		{
			href: '/more',
			label: 'More',
			icon: 'more',
			under: [
				'/more',
				'/purchases',
				'/materials',
				'/plan',
				'/properties',
				'/contacts',
				'/settings',
				'/waiting',
			],
		},
	] as const;
	const isHere = (tab: (typeof tabs)[number]) =>
		router.path === tab.href || tab.under.some((u) => router.path.startsWith(u));

	const waiting = $derived(app.queue.length - app.refused.length);
	const lateOrToday = $derived(app.jobs.filter((j) => j.date && j.date <= app.today).length);

	/** Every database has a property, so without one the first copy has not arrived yet. */
	const empty = $derived(app.properties.length === 0);

	void app.start();

	$effect(() => {
		if (!app.signedIn) return;
		renew().catch((err) => console.info('the push subscription was not renewed', err));
		// Otherwise the browser may delete waiting entries when the device is full.
		void navigator.storage?.persist?.();
	});
</script>

<svelte:document onclick={router.click} />

{#if app.started && !app.signedIn}
	<SignIn />
{:else if app.started}
	<div class="frame">
		<nav aria-label="Main">
			{#each tabs as tab (tab.href)}
				<a href={tab.href} aria-current={isHere(tab) ? 'page' : undefined}>
					<span class="icon">
						<Icon name={tab.icon} />
						{#if tab.href === '/' && lateOrToday > 0}<b>{lateOrToday}</b>{/if}
					</span>
					{tab.label}
				</a>
			{/each}
			<a class="add" href="/log/new"><Icon name="plus" /><span>Add entry</span></a>
		</nav>
		<main>
			{#if app.refused.length > 0}
				<a class="notice refused" href="/waiting">
					{app.refused.length === 1 ? '1 change was' : `${app.refused.length} changes were`} not accepted. See why
				</a>
			{:else if waiting > 0 && app.syncState !== 'busy'}
				<a class="notice" href="/waiting">
					{waiting === 1 ? '1 change is' : `${waiting} changes are`} waiting to be sent
				</a>
			{:else if app.syncState === 'offline'}
				<p class="notice">
					Rootbook cannot be reached.
					{empty ? 'Nothing is on this device yet.' : 'You see the copy on this device.'}
				</p>
			{:else if app.syncState === 'failed'}
				<p class="notice refused">The server has a problem. What you add stays on this device.</p>
			{:else if empty}
				<p class="notice">Everything is being loaded to this device.</p>
			{/if}
			{#if !empty}
				{#key router.path + router.query}
					<page.component id={page.id} />
				{/key}
			{/if}
		</main>
	</div>
{/if}

<style>
	.frame {
		--gutter: 1rem;
		min-height: 100dvh;
		padding-bottom: calc(var(--nav) + env(safe-area-inset-bottom));
	}

	main {
		max-width: 44rem;
		margin-inline: auto;
		padding: calc(1rem + env(safe-area-inset-top)) var(--gutter) 2rem;
	}

	nav {
		position: fixed;
		inset: auto 0 0;
		z-index: 2;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		height: calc(var(--nav) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: var(--frond);
	}

	nav a {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 0.1rem;
		color: #d5e8de;
		font-size: 0.82rem;
		font-weight: 600;
		text-decoration: none;
	}

	nav a:focus-visible {
		outline-color: #fff;
		outline-offset: -4px;
	}

	nav a[aria-current] {
		color: #fff;
		box-shadow: inset 0 4px var(--tag);
	}

	/* The add button sits in the middle, where a thumb reaches it from both sides. */
	.add {
		grid-column: 3;
		grid-row: 1;
		color: #fff;
	}

	nav a:nth-child(3) {
		grid-column: 4;
	}

	nav a:nth-child(4) {
		grid-column: 5;
	}

	.icon {
		position: relative;
	}

	.icon b {
		position: absolute;
		top: -0.45rem;
		left: 1.05rem;
		min-width: 1.2rem;
		padding: 0 0.3rem;
		border-radius: 1rem;
		background: var(--tag);
		color: var(--ink);
		font-size: 0.78rem;
		line-height: 1.2rem;
		text-align: center;
	}

	.notice {
		display: block;
		margin-bottom: 1rem;
		padding: 0.6rem 0.85rem;
		border-radius: 0.6rem;
		background: var(--rain-ground);
		color: var(--rain);
		font-weight: 600;
	}

	.refused {
		background: var(--late-ground);
		color: var(--late);
	}

	@media (min-width: 52rem) {
		.frame {
			--gutter: 2rem;
			padding: 0 0 0 12rem;
		}

		nav {
			inset: 0 auto 0 0;
			display: flex;
			flex-direction: column;
			gap: 0.25rem;
			width: 12rem;
			height: auto;
			padding: 1.25rem 0.75rem;
		}

		nav a {
			display: flex;
			align-items: center;
			justify-content: flex-start;
			gap: 0.75rem;
			padding: 0.65rem 0.85rem;
			border-radius: 0.6rem;
			font-size: 1rem;
		}

		nav a[aria-current] {
			background: #ffffff1f;
			box-shadow: inset 4px 0 var(--tag);
		}

		.add {
			order: -1;
			margin-bottom: 0.75rem;
			background: var(--tag);
			color: var(--ink);
		}

		main {
			padding-top: 2rem;
		}
	}
</style>
