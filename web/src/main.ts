import '@fontsource-variable/atkinson-hyperlegible-next';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { router } from './lib/router.svelte.ts';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
	navigator.serviceWorker.register('/sw.js').catch((err) => console.error('no offline use', err));
	navigator.serviceWorker.addEventListener('message', (event) => {
		if (event.data?.go) router.go(event.data.go);
	});
}

export default mount(App, { target: document.getElementById('app')! });
