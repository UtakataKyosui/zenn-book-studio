/** A screen of the app, as addressed by the URL path. */
export type AppRoute =
  | { page: "dashboard" }
  | { page: "settings" }
  | { page: "manuscript"; id: string };

const settingsPath = "/settings";

/** Reads a path segment, or null when it cannot name a file: empty, relative, or containing a slash. */
function segment(raw: string) {
  try {
    const value = decodeURIComponent(raw);
    return value && value !== "." && value !== ".." && !value.includes("/") ? value : null;
  } catch {
    return null;
  }
}

/**
 * Maps a URL path to a screen: `/articles/<slug>`, `/books/<slug>/<chapter>` (`.md` omitted;
 * `config.yaml`, `print.yaml` and Markdown with ambiguous suffixes keep their extensions) and `/settings`. Returns null for any other path
 * except `/`, which is the dashboard.
 */
export function parseAppRoute(pathname: string): AppRoute | null {
  const parts = pathname.replace(/\/$/, "").split("/").slice(1);
  if (parts.length === 0) return { page: "dashboard" };
  if (parts.length === 1 && parts[0] === "settings") return { page: "settings" };
  const names = parts.slice(1).map(segment);
  if (names.some((name) => name === null)) return null;
  if (parts[0] === "articles" && names.length === 1 && !names[0]!.endsWith(".yaml"))
    return { page: "manuscript", id: "articles/" + markdownFile(names[0]!) };
  if (parts[0] === "books" && names.length === 2) {
    const file = names[1]!.endsWith(".yaml") ? names[1] : markdownFile(names[1]!);
    return { page: "manuscript", id: "books/" + names[0] + "/" + file };
  }
  return null;
}

function markdownFile(name: string) {
  return name.endsWith(".md") ? name : name + ".md";
}

/** The URL path of a screen. */
export function appRoutePath(route: AppRoute) {
  if (route.page === "settings") return settingsPath;
  if (route.page === "dashboard") return "/";
  const id = /(?:\.yaml|\.md)\.md$/.test(route.id) ? route.id : route.id.replace(/\.md$/, "");
  return "/" + id.split("/").map(encodeURIComponent).join("/");
}

/** Whether the path is a screen of the app rather than an API route or a file. */
export function isAppRoutePath(pathname: string) {
  return parseAppRoute(pathname) !== null;
}
