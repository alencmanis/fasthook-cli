import { readFile } from "node:fs/promises";

export type ApiRequestOptions = {
  method: string;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  apiKey: string;
  teamId?: string | null;
};

const BASE_URL = "https://api.fasthook.io/v1";
const API_ORIGIN = new URL(BASE_URL).origin;
const BASE_DIRECTORY_URL = `${BASE_URL}/`;
const API_BASE_PATH = new URL(BASE_DIRECTORY_URL).pathname;

function isAbsoluteUrlReference(value: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(value) || /^(?:\/\/|\\\\)/.test(value);
}

function hasUnsafePathSegment(value: string): boolean {
  const pathReference = value.split(/[?#]/, 1)[0].replace(/\\/g, "/");
  return pathReference.split("/").some((segment) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return true;
    }
    return decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\");
  });
}

export function buildApiUrl(path: string, query?: Record<string, string>): URL {
  const value = path.trim();
  if (!value) throw new Error("API path is required");

  if (isAbsoluteUrlReference(value)) {
    let absoluteUrl: URL;
    try {
      absoluteUrl = new URL(value, BASE_DIRECTORY_URL);
    } catch {
      throw new Error("API URL is invalid");
    }
    if (absoluteUrl.protocol !== "https:") {
      throw new Error("API URL must use HTTPS");
    }
    throw new Error("Authenticated API requests require a relative path");
  }
  if (hasUnsafePathSegment(value)) {
    throw new Error("API path contains an unsafe traversal or encoded separator");
  }

  let url: URL;
  try {
    url = new URL(`./${value.replace(/^[\\/]+/, "")}`, BASE_DIRECTORY_URL);
  } catch {
    throw new Error("API URL is invalid");
  }

  if (url.protocol !== "https:") {
    throw new Error("API URL must use HTTPS");
  }
  if (url.origin !== API_ORIGIN) {
    throw new Error(`API URL must use the FastHook API origin (${API_ORIGIN})`);
  }
  if (!url.pathname.startsWith(API_BASE_PATH)) {
    throw new Error(`API path must stay under ${API_BASE_PATH}`);
  }
  if (url.username || url.password) {
    throw new Error("API URL must not contain embedded credentials");
  }

  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.append(name, String(value));
      }
    }
  }
  return url;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function buildHeaders(apiKey: string, teamId?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`
  };
  if (teamId) headers["x-team-id"] = teamId;
  return headers;
}

export async function apiRequest(options: ApiRequestOptions): Promise<unknown> {
  const url = buildApiUrl(options.path, options.query);
  const headers = buildHeaders(options.apiKey, options.teamId);
  const requestInit: RequestInit = {
    method: options.method,
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers,
    body: undefined
  };

  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    requestInit.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, requestInit);
  const text = await response.text();
  const data = parseJson(text);

  if (!response.ok) {
    const message = typeof data === "object" && data !== null && "message" in data ? (data as Record<string, unknown>).message : text;
    const error = new Error(`API request failed (${response.status}): ${String(message)}`);
    throw error;
  }

  return data;
}

export async function loadJsonFromFile(path: string): Promise<unknown> {
  const content = await readFile(path, "utf8");
  return JSON.parse(content);
}
