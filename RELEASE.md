The Windows x64 CLI now lists workflow runs, including step results, and supports scoped tests and retries. Use `fasthook workflows runs --status failed --limit 20`. Catalog and workflow lists accept a cursor or `--all` for JSON Lines.

**Migration from v0.1.2** — retired Gateway commands and session-only commands are no longer advertised or dispatched. Move forwarding to a webhook workflow with an HTTP action. Existing local tunnel configuration is preserved. Use a project key with `control:read` for monitoring. Tests and retries require `control:execute` and an explicit route grant. The raw API command now accepts relative paths only.

Run `fasthook.exe --help` for the available commands. See README.md for examples and authentication.
