#!/usr/bin/env node
import { resolveCommand, requestPages } from "./commands.js";
import { parseCliArgs, getBooleanFlag, getStringFlag } from "./args.js";
import { DEFAULT_TUNNEL_URL, deleteConfig, getConfigPath, loadConfig, maskSecret, saveConfig } from "./config.js";
import { normalizeLocalTarget } from "./http.js";
import { runTunnel } from "./tunnel.js";
import { apiRequest, loadJsonFromFile } from "./api.js";
import type { FasthookConfig } from "./types.js";

const DEFAULT_LOCAL_TARGET = "8080";

function printHelp(): void {
  console.log(`fasthook CLI

Usage:
  fasthook login --api-key fhp_xxx [--team tm_xxx]
  fasthook logout
  fasthook config [--team tm_xxx] [--destination des_xxx]
  fasthook tunnel [--destination des_xxx] [--to 8080]

Read with control:read:
  fasthook workflows runs [--status failed|succeeded|queued|running] [--q text] [--source_id id]
  fasthook action-providers list|operations|operation|settings [provider] [operation]
  fasthook source-providers list|operations|operation|settings|manual [provider] [operation]
  fasthook requests list|count|get|trace|events|ignored-events [id]
  fasthook events list|count|get [id]
  fasthook requests bulk-operations list
  fasthook events bulk-operations list|get [id]
  fasthook attempts list|get [id]
  fasthook metrics requests|events|sources|connections|destinations|transformations
  fasthook filters list|get [id]
  fasthook formatter catalog
  fasthook auth me

Execute with control:execute and a matching route grant:
  fasthook workflows retry <workflowId> <runId> --json-file retry.json
  fasthook workflows test-trigger|test-action|test-loop-step|test-code|test-ai <workflowId>
  fasthook requests retry <id> | bulk-operations create
  fasthook sources run|channel-retry <id>
  fasthook filters test | transformations validate|run | formatter test | aggregate test

Raw API:
  fasthook api <method> <relative-path> [--json '{...}' | --json-file file.json]

Pagination:
  --limit N --cursor TOKEN    One page by default. Use next_cursor for the next page.
  --all                       Stream workflow and catalog pages as JSON Lines, one record per line.
  --q TEXT --from now-24h --to ISO_DATE    Filters depend on the route.
  --version                   Print the CLI version when used alone.

Options:
  -d, --destination   CLI destination id, for example des_xxx
  -t, --to            Local target port or URL, for example 8080 or http://localhost:8080.
      --api-key       Project API key. Can also use FASTHOOK_API_KEY.
      --team          Team id to scope API requests. Can also use FASTHOOK_TEAM_ID.
      --json          JSON string for POST/PUT/PATCH bodies.
      --json-file     JSON file path for POST/PUT/PATCH bodies.
  -q, --quiet         Print only connect/disconnect and fatal errors.
  -v, --verbose       Print per-delivery logs.
  -h, --help          Show help.
`);
}

function requireValue(value: string | null, message: string): string {
  if (!value) throw new Error(message);
  return value;
}

function updateStoredOptions(flags: Record<string, string | boolean>, config: FasthookConfig): FasthookConfig {
  const destinationId = getStringFlag(flags, "destination");
  const teamId = getStringFlag(flags, "team");

  return {
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
    ...(destinationId || config.destinationId ? { destinationId: destinationId ?? config.destinationId } : {}),
    ...(teamId || config.teamId ? { teamId: teamId ?? config.teamId } : {})
  };
}

function hasStoredOptionFlags(flags: Record<string, string | boolean>): boolean {
  return Boolean(getStringFlag(flags, "destination") || getStringFlag(flags, "team"));
}

function looksLikeLocalTarget(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) || /^https?:\/\//i.test(trimmed) || /^(localhost|127\.0\.0\.1|\[?::1\]?)(?::\d+)?(?:\/|$)/i.test(trimmed);
}

async function parseRequestBody(flags: Record<string, string | boolean>): Promise<unknown> {
  const jsonText = getStringFlag(flags, "json");
  if (jsonText) {
    return JSON.parse(jsonText);
  }

  const jsonFile = getStringFlag(flags, "json-file");
  if (jsonFile) {
    return await loadJsonFromFile(jsonFile);
  }

  return undefined;
}

function extractQueryFlags(flags: Record<string, string | boolean>): Record<string, string> {
  const reserved = new Set(["api-key", "team", "json", "json-file", "help", "quiet", "verbose", "all"]);
  const query: Record<string, string> = {};

  for (const [key, value] of Object.entries(flags)) {
    if (reserved.has(key)) continue;
    if (typeof value === "string") {
      query[key] = value;
    } else if (value === true) {
      query[key] = "true";
    }
  }

  return query;
}

async function executeResourceCommand(
  resource: string, parsed: ReturnType<typeof parseCliArgs>, config: FasthookConfig
): Promise<void> {
  const command = resolveCommand(resource, parsed.positionals);
  const apiKey = getStringFlag(parsed.flags, "api-key") ?? process.env.FASTHOOK_API_KEY?.trim() ?? config.apiKey ?? null;
  const teamId = getStringFlag(parsed.flags, "team") ?? process.env.FASTHOOK_TEAM_ID?.trim() ?? config.teamId;
  const all = getBooleanFlag(parsed.flags, "all");
  const options = {
    apiKey: requireValue(apiKey, "Project API key required. Use FASTHOOK_API_KEY or fasthook login."),
    teamId, query: extractQueryFlags(parsed.flags), body: await parseRequestBody(parsed.flags)
  };
  for await (const record of requestPages(command, options, all)) {
    const output = JSON.stringify(record, null, all ? undefined : 2) + "\n";
    if (!process.stdout.write(output)) await new Promise(resolve => process.stdout.once("drain", resolve));
  }
}

async function executeApiFallback(parsed: ReturnType<typeof parseCliArgs>, config: FasthookConfig): Promise<void> {
  const method = parsed.positionals[0]?.toUpperCase() ?? null;
  const path = parsed.positionals[1]?.trim() ?? null;
  if (!method || !path) {
    throw new Error("Usage: fasthook api <method> <path> [--json '{...}' | --json-file file.json]");
  }

  const apiKey = getStringFlag(parsed.flags, "api-key") ?? process.env.FASTHOOK_API_KEY?.trim() ?? config.apiKey ?? null;
  const teamId = getStringFlag(parsed.flags, "team") ?? process.env.FASTHOOK_TEAM_ID?.trim() ?? config.teamId ?? null;
  const body = await parseRequestBody(parsed.flags);
  const query = extractQueryFlags(parsed.flags);

  if (getBooleanFlag(parsed.flags, "all")) throw new Error("Use a named paginated command with --all.");
  const result = await apiRequest({
    apiKey: requireValue(apiKey, "API key is required. Run fasthook login --api-key fhp_xxx or pass --api-key."),
    teamId,
    method,
    path,
    query,
    body
  });

  console.log(JSON.stringify(result, null, 2));
}

async function main(): Promise<void> {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (!parsed.command && getBooleanFlag(parsed.flags, "version")) { console.log("0.2.0"); return; }
  if (!parsed.command || getBooleanFlag(parsed.flags, "help")) {
    printHelp();
    return;
  }

  const config = await loadConfig();
  const command = parsed.command.toLowerCase();

  if (command === "login") {
    const apiKey = getStringFlag(parsed.flags, "api-key") ?? parsed.positionals[0]?.trim() ?? null;
    const nextConfig: FasthookConfig = {
      ...updateStoredOptions(parsed.flags, config),
      apiKey: requireValue(apiKey, "API key is required. Use: fasthook login --api-key fhp_xxx")
    };
    await saveConfig(nextConfig);
    console.log(`Saved credentials to ${getConfigPath()}`);
    return;
  }

  if (command === "logout") {
    await deleteConfig();
    console.log(`Removed ${getConfigPath()}`);
    return;
  }

  if (command === "config") {
    if (getStringFlag(parsed.flags, "to", "local-url")) {
      throw new Error("Local target is runtime-only. Use: fasthook tunnel or fasthook tunnel --to http://localhost:8080");
    }
    if (hasStoredOptionFlags(parsed.flags)) {
      await saveConfig(updateStoredOptions(parsed.flags, config));
      console.log(`Updated ${getConfigPath()}`);
      return;
    }

    console.log(`Config: ${getConfigPath()}`);
    console.log(`API key: ${maskSecret(config.apiKey)}`);
    console.log(`Destination: ${config.destinationId ?? "(not set)"}`);
    console.log(`Team id: ${config.teamId ?? "(not set)"}`);
    console.log(`Default local target: ${normalizeLocalTarget(DEFAULT_LOCAL_TARGET)} (runtime-only)`);
    return;
  }

  if (command === "tunnel") {
    const firstPositional = parsed.positionals[0]?.trim();
    const secondPositional = parsed.positionals[1]?.trim();
    const positionalLocalUrl = looksLikeLocalTarget(firstPositional) ? firstPositional : secondPositional;
    const positionalDestinationId = looksLikeLocalTarget(firstPositional) ? null : firstPositional;
    const apiKey =
      getStringFlag(parsed.flags, "api-key") ?? process.env.FASTHOOK_API_KEY?.trim() ?? config.apiKey ?? null;
    const destinationId =
      getStringFlag(parsed.flags, "destination") ??
      process.env.FASTHOOK_DESTINATION_ID?.trim() ??
      positionalDestinationId ??
      config.destinationId ??
      null;
    const localUrl =
      getStringFlag(parsed.flags, "to", "local-url") ??
      process.env.FASTHOOK_LOCAL_URL?.trim() ??
      positionalLocalUrl ??
      DEFAULT_LOCAL_TARGET;

    await runTunnel({
      apiKey: requireValue(apiKey, "API key is required. Run fasthook login --api-key fhp_xxx or pass --api-key."),
      destinationId: requireValue(destinationId, "Destination id is required. Use --destination des_xxx."),
      localUrl: normalizeLocalTarget(localUrl),
      tunnelUrl: DEFAULT_TUNNEL_URL,
      verbose: getBooleanFlag(parsed.flags, "verbose"),
      quiet: getBooleanFlag(parsed.flags, "quiet")
    });
    return;
  }

  if (command === "api") {
    await executeApiFallback(parsed, config);
    return;
  }

  await executeResourceCommand(command, parsed, config);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
