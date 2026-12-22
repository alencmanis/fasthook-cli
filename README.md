# FastHook CLI

Download [fasthook.exe for Windows x64](https://github.com/alencmanis/fasthook-cli/releases/latest/download/fasthook.exe) or use Node.js 22+ with `npm ci`, `npm run build` and `node dist/index.js --help`. The examples assume the executable is on PATH.

## Sign in

Use a FastHook project API key. Prefer the `FASTHOOK_API_KEY` environment variable injected by your secret manager. Alternatively, `fasthook login --api-key <key>` saves the key in plaintext in your local ~/.fasthook/config.json file. Shell history may record command-line secrets. Override the location with `FASTHOOK_CONFIG`. Run `fasthook auth me` to check access. Local logout removes the local configuration. It does not revoke the key or clear environment variables. A key belongs to one project. Use `--team` or `FASTHOOK_TEAM_ID` only for that same project.

## Monitor workflows

```sh
fasthook workflows runs --from now-24h --status failed --limit 20
fasthook workflows runs --q "Order sync" --limit 10
fasthook workflows runs --from now-24h --status succeeded --all
fasthook requests count --from now-1h
fasthook requests trace req_example
fasthook events list --limit 20
fasthook attempts list --limit 20
```

With `control:read`, the activity endpoint shows run IDs, workflow names, times and step outcomes. Filter by queued, running, failed or succeeded. Use `--source_id` for one source. The query searches workflow names, source names and request IDs. Use Dashboard for workflow definitions, credentials, team settings and editing.

## Browse integrations

```sh
fasthook action-providers list --q mail --limit 10
fasthook source-providers list --limit 25
fasthook source-providers list --limit 25 --cursor "CURSOR_FROM_LAST_PAGE"
fasthook action-providers operations trello --all
fasthook action-providers operation trello trello.create_card
```

Lists of providers, operations and workflow runs return a page with models and next_cursor. Keep filters unchanged between pages. Request 1–100 records per page. Use `--all` for newline-delimited records until the cursor is null. A midstream error exits nonzero and earlier output may be partial.

## Tests and retries

Only use these with `control:execute` and a matching grant. Retrying or testing can send real messages or repeat other external actions. Check the original outcome first. For a failed step, put `{"step_id":"wfs_example"}` in retry.json and run `fasthook workflows retry wfl_example run_example --json-file retry.json` with actual IDs. A retry can rerun downstream steps. Check activity again to verify completion. For other bodies and supported routes see the [Control API contract](https://www.fasthook.io/openapi/project-api-keys.json).

## Migrating from 0.1.2

Gateway forwarding has retired. Use a workflow with a webhook trigger and an HTTP action. Legacy destination, connection and event writes are unavailable. Session-only operations belong in Dashboard. Existing CLI destinations can still attempt a tunnel with `tunnel:connect` and `fasthook tunnel --destination des_example --to 8080`. The local target is runtime-only. A connected tunnel does not restore retired forwarding.

The raw command accepts paths under https://api.fasthook.io/v1 only, for example `fasthook api GET /workflow-activity --limit 10`. It cannot bypass server permissions. See `fasthook --help` for the command list.

## Development

Run `npm test` for compilation, request tests and contract checks. Build the Windows executable with `npm run build:exe`. Version tags trigger tests and a Windows build with an executable smoke check before GitHub publication.
