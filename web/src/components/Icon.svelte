<script lang="ts">
	const paths = {
		due: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4M9 15l2 2 4-4',
		trees:
			'M12 21c0-5 0-8 1-11M13 10c-2-4-6-5-9-3 3-1 6 0 9 3zM13 10c-1-4 1-7 5-7-3 1-5 3-5 7zM13 10c3-2 6-1 8 2-3-2-5-2-8-2zM13 10c-4-1-7 1-8 5 2-3 5-4 8-5zM8 21h8',
		log: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
		more: 'M4 7h16M4 12h16M4 17h16',
		plus: 'M12 5v14M5 12h14',
		back: 'M15 5l-7 7 7 7',
		rain: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
		camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
		phone: 'M6 3h4l2 5-3 2c1 2 3 4 5 5l2-3 5 2v4c0 1-1 2-2 2C11 20 4 13 4 5c0-1 1-2 2-2z',
	};
	let { name }: { name: keyof typeof paths } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>

<style>
	svg {
		display: block;
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.9;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
