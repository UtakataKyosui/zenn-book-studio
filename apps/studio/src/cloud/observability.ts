/**
 * Structured logs for Workers Logs. One JSON object per line, so the dashboard can filter by field.
 * Only the path (no query string), method, status, error name, and CF-Ray are recorded.
 * Never add tokens, Cookies, request or response bodies, error messages, or user names here.
 */
type LogEvent = "worker_error" | "rate_limited" | "rate_limit_unavailable";

interface LogFields {
  status?: number;
  error?: unknown;
  scope?: "user" | "ip" | "mcp" | "oauth" | "mcpIp";
}

const maxPathLength = 200;

function errorName(error: unknown) {
  return (error instanceof Error ? error.name : typeof error).slice(0, 80);
}

function logLine(event: LogEvent, request: Request, { status, error, scope }: LogFields) {
  return JSON.stringify({
    event,
    method: request.method,
    path: new URL(request.url).pathname.slice(0, maxPathLength),
    status,
    error: error === undefined ? undefined : errorName(error),
    scope,
    ray: request.headers.get("CF-Ray") ?? undefined,
  });
}

/** Records a Worker exception or a 5xx response so that production errors can be searched. */
export function logWorkerError(request: Request, status: number, error?: unknown) {
  if (status >= 500) console.error(logLine("worker_error", request, { status, error }));
}

export function logRateLimited(request: Request, scope: "user" | "ip" | "mcp" | "oauth" | "mcpIp") {
  console.warn(logLine("rate_limited", request, { status: 429, scope }));
}

export function logRateLimitUnavailable(request: Request, error: unknown) {
  console.error(logLine("rate_limit_unavailable", request, { error }));
}
