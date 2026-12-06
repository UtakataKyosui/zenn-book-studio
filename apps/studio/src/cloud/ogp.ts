/** The Workers runtime global. Only the members used here. */
declare const HTMLRewriter: {
  new (): {
    on(
      selector: string,
      handlers: {
        element(element: { append(content: string, options: { html: true }): void }): void;
      },
    ): { transform(response: Response): Response };
  };
};

const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Meta tags that need an absolute URL. index.html also ships in the npm package, so the online
 * origin is added here instead of being written there.
 */
export function ogpTags(origin: string): string {
  return [
    ["og:url", origin + "/"],
    ["og:image", origin + "/og-image.png"],
  ]
    .map(([property, content]) => `<meta property="${property}" content="${escape(content)}" />`)
    .join("");
}

/** Adds the origin-dependent OGP tags to an HTML response. Other responses pass through. */
export function withOgp(response: Response, origin: string): Response {
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith("text/html"))
    return response;
  const tags = ogpTags(origin);
  return new HTMLRewriter()
    .on("head", { element: (head) => head.append(tags, { html: true }) })
    .transform(response);
}
