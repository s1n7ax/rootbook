# Rootbook

Rootbook keeps the records of your trees, from the day you buy a seedling, and tells you when the next job on them is due.

- Every tree has its own page with its details, photos, measurements and history.
- Trees can stand on several properties. Each property counts its own trees, and has its own jobs, costs and rain forecast.
- Your phone gets a notification when a fertilizer day, or any other job, is due. It also says which of the coming days look rainy.
- It works in the garden without a connection. New entries and photos wait on the phone, and are sent later.
- It adds up what you spent, and what is left of each material.

It is a web app for one person, and runs in one container on a machine of your own. [docs/deploy.md](docs/deploy.md) says how to run it.

## Development

You need Go 1.27 and Node.js 24.

```sh
(cd web && npm ci && npm run build)
ROOTBOOK_PASSWORD=test ROOTBOOK_DATA=./data go run .
```

Rootbook is then at http://localhost:8080. While you work on the web app, run `npm run dev` in `web/` next to it.

| Check                    | Command                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Go code                  | `gofmt -l main.go internal web/embed.go`, `go vet . ./internal/...`, `go test ./internal/...` |
| Web app, in `web/`       | `npm run format:check`, `npm run check`, `npm test`                                           |
| The whole app, in `web/` | `npm run e2e`, after `npm run build` and `go build -o rootbook .`                             |

The browser tests need Chromium once: `npx playwright install chromium`. Where that does not work, set `CHROMIUM_PATH` to a Chromium of your own.

[GLOSSARY.md](GLOSSARY.md) defines the words that the app and the code use, and [docs/adr](docs/adr) explains the larger decisions. Some rules exist in Go and in TypeScript, so change them together: when a job is due, which both test with `testdata/due-cases.json`, and how records from before there were properties are upgraded, which both test with `testdata/upgrade-case.json`.

## License

[GPL-3.0](LICENSE)
