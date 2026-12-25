# One Go binary with SQLite and an embedded Svelte app

Rootbook runs as a single container in a homelab, for one person. The server is one Go binary with a SQLite driver that needs no C compiler, and the Svelte web app is embedded in it. So the image is small, builds for Intel/AMD and ARM alike, and keeps everything in one data folder.

## Considered Options

- **TypeScript on the server too.** It would share the due-date rules with the web app instead of writing them twice. Rejected because it needs a Node runtime, and because the owner already runs and maintains another app built with Go, SQLite and Svelte.
- **PostgreSQL.** Rejected: a second container to run and back up, for one user.
