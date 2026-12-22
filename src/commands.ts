import { apiRequest, type ApiRequestOptions } from "./api.js";

type Route = {method: "GET" | "POST" | "PUT"; path: string; paged?: boolean};
const get = (path: string, paged = false): Route => ({method: "GET", path, paged});
const post = (path: string): Route => ({method: "POST", path});
const put = (path: string): Route => ({method: "PUT", path});
function catalog(root: string) {
  return {
    list: get(root, true),
    operations: get(root + "/:provider/operations", true),
    operation: get(root + "/:provider/operations/:operation"),
    settings: get(root + "/:provider/settings")
  };
}

export const routes: Record<string, Record<string, Route>> = {
  workflows: {
    runs: get("/workflow-activity", true),
    retry: post("/workflows/:workflowId/runs/:runId/retry"),
    "test-trigger": post("/workflows/:workflowId/test-trigger"),
    "test-action": post("/workflows/:workflowId/test-action"),
    "test-loop-step": post("/workflows/:workflowId/test-loop-step"),
    "test-code": post("/workflows/:workflowId/test-code"),
    "test-ai": post("/workflows/:workflowId/test-ai")
  },
  "action-providers": catalog("/action-providers"),
  "source-providers": {...catalog("/source-providers"), manual: get("/source-providers/manual")},
  filters: {list: get("/filters"), get: get("/filters/:id"), test: post("/filters/test")},
  formatter: {catalog: get("/workflow-formatter/catalog"), test: post("/workflow-formatter/test")},
  aggregate: {test: post("/workflow-aggregate/test")},
  transformations: {validate: put("/transformations/validate"), run: put("/transformations/run")},
  sources: {run: post("/sources/:id/run"), "channel-retry": post("/sources/:id/channel-retry")},
  requests: {
    list: get("/requests"), count: get("/requests/count"), get: get("/requests/:id"),
    trace: get("/requests/:id/trace"), retry: post("/requests/:id/retry"),
    events: get("/requests/:id/events"), "ignored-events": get("/requests/:id/ignored_events"),
    "bulk-operations-list": get("/requests/bulk_operations"),
    "bulk-operations-create": post("/requests/bulk_operations")
  },
  events: {
    list: get("/events"), count: get("/events/count"), get: get("/events/:id"),
    "bulk-operations-list": get("/events/bulk_operations"),
    "bulk-operations-get": get("/events/bulk_operations/:id")
  },
  attempts: {list: get("/attempts"), get: get("/attempts/:id")},
  metrics: {
    requests: get("/metrics/requests"), events: get("/metrics/events"), sources: get("/metrics/sources"),
    destinations: get("/metrics/destinations"), connections: get("/metrics/connections"),
    transformations: get("/metrics/transformations")
  },
  auth: {me: get("/auth/me")}
};

export function resolveCommand(resource: string, args: string[]): Route {
  const values = [...args];
  let action = values.shift()?.toLowerCase() || (resource === "workflows" ? "runs" : "list");
  if (action === "bulk-operations") action += "-" + (values.shift()?.toLowerCase() || "list");
  const actions = Object.hasOwn(routes, resource) ? routes[resource] : null;
  if (!actions || !Object.hasOwn(actions, action)) {
    if (["connections","destinations","events","transformations","filters"].includes(resource)) {
      throw new Error("Unsupported Gateway command. Forwarding is retired. Use a webhook workflow and an HTTP action.");
    }
    throw new Error("Unsupported project-key command. Run fasthook --help for available operations.");
  }
  const route = actions[action];
  const path = route.path.replace(/:(\w+)/g, (_, key) => {
    const value = values.shift()?.trim();
    if (!value || /[/\\?#]/.test(value) || value === "." || value === "..") throw new Error("Missing or invalid " + key);
    return encodeURIComponent(value);
  });
  if (values.length) throw new Error("Unexpected positional arguments. Use --help for command syntax.");
  return {...route, path};
}

export async function* requestPages(route: Route, options: Omit<ApiRequestOptions,"method"|"path">, all: boolean) {
  if (all && !route.paged) throw new Error("--all requires a workflow activity or provider list.");
  const query = {...options.query};
  if (route.paged && query.limit && !/^(?:[1-9]\d?|100)$/.test(query.limit)) throw new Error("Use --limit 1 to 100.");
  const cursors = new Set<string>();
  if (query.cursor) cursors.add(query.cursor);
  for (;;) {
    const result = await apiRequest({...options, method: route.method, path: route.path, query});
    if (!all) { yield result; return; }
    const page = result as {models?: unknown[]; next_cursor?: unknown} | null;
    if (!Array.isArray(page?.models) || page.models.length > 100) throw new Error("Invalid page of results.");
    const cursor = page.next_cursor;
    if (cursor !== null && (typeof cursor !== "string" || !cursor || cursors.has(cursor))) {
      throw new Error("Invalid or repeated next_cursor.");
    }
    yield* page.models;
    if (cursor === null) return;
    cursors.add(cursor);
    query.cursor = cursor;
  }
}
