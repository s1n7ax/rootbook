class Router {
	path = $state(location.pathname);
	query = $state.raw(new URLSearchParams(location.search));
	#depth = 0;

	constructor() {
		addEventListener('popstate', () => this.#read());
	}

	#read() {
		this.path = location.pathname;
		this.query = new URLSearchParams(location.search);
	}

	go(to: string): void {
		this.#depth++;
		history.pushState(null, '', to);
		this.#read();
		scrollTo(0, 0);
	}

	/** Goes to the page before this one, or to `fallback` when the app was opened here. */
	back(fallback: string): void {
		if (this.#depth > 0) {
			this.#depth--;
			history.back();
		} else {
			history.replaceState(null, '', fallback);
			this.#read();
		}
	}

	/** Follows a click on a link inside the app without loading the page again. */
	click = (event: MouseEvent): void => {
		const link = (event.target as Element).closest('a');
		if (!link || event.defaultPrevented || event.button !== 0) return;
		if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		if (link.origin !== location.origin || link.target || link.hasAttribute('download')) return;
		event.preventDefault();
		if (link.pathname + link.search !== location.pathname + location.search)
			this.go(link.pathname + link.search);
	};
}

export const router = new Router();
