import { test, expect } from "./fixtures.ts";

test.use({ serviceWorkers: "allow" });

// e2e is type-checked without the DOM library; these are the browser APIs the test reads.
interface Browser {
  navigator: { serviceWorker: { ready: Promise<{ scope: string }>; controller: object | null } };
  caches: {
    keys(): Promise<string[]>;
    open(name: string): Promise<{ keys(): Promise<{ url: string }[]> }>;
  };
}

type BrowserFontFace = { family: string; status: string };

test("Service Workerがアプリの画面だけを保存し、オフラインでも画面を開ける", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifest).toBe("/manifest.webmanifest");
  const response = await page.request.get(manifest!);
  expect(response.headers()["content-type"]).toBe("application/manifest+json");
  const body = await response.json();
  expect(body.start_url).toBe("/");
  for (const { src } of [...body.icons, ...body.screenshots])
    expect((await page.request.get(src)).ok(), src).toBe(true);

  const scope = await page.evaluate(
    async () => (await (globalThis as unknown as Browser).navigator.serviceWorker.ready).scope,
  );
  expect(scope).toBe(new URL("/", page.url()).href);
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => !!(globalThis as unknown as Browser).navigator.serviceWorker.controller),
    )
    .toBe(true);
  // Load the manuscript list and an image so private routes are requested while controlled.
  await page.locator('[data-dashboard-id="books/demo/config.yaml"]').click();
  await expect(page.getByTestId("active-file")).not.toBeEmpty();
  await page.evaluate(() => fetch("/images/sample.png"));

  const cached = await page.evaluate(async () => {
    const { caches } = globalThis as unknown as Browser;
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        urls.push(new URL(request.url).pathname);
    return urls;
  });
  expect(cached).toContain("/index.html");
  expect(cached.some((path) => path.startsWith("/assets/index-"))).toBe(true);
  const previewModule = cached.find((path) => /^\/assets\/browser-preview-.*\.js$/.test(path));
  // The renderer and fonts can be needed for the first time after going offline.
  expect(cached.some((path) => /^\/assets\/KaTeX_.*\.woff2$/.test(path))).toBe(true);
  expect(previewModule).toBeTruthy();
  expect(
    cached.filter((path) => /^\/(api|auth|preview|images|manuscripts)(\/|$)/.test(path)),
  ).toEqual([]);

  await context.setOffline(true);
  // An unused chunk and its lazy syntax-highlighter dependencies remain available
  // even when the network (or a subsequent deployment) no longer has those files.
  const preview = await page.evaluate(async (path) => {
    const { browserPreview } = await import(path);
    return browserPreview(
      "articles/sample.md",
      "# 検証\n\n```ts\nconst value = 1;\n```\n\n$x^2$\n",
    );
  }, previewModule!);
  expect(preview).toContain("検証");
  expect(preview).toContain("value");
  await page.locator("#root").evaluate((root, srcdoc) => {
    const frame = root.ownerDocument.createElement("iframe");
    frame.id = "offline-zenn-preview";
    frame.sandbox.add("allow-scripts", "allow-same-origin");
    frame.srcdoc = srcdoc;
    root.after(frame);
  }, preview);
  const math = page.frameLocator("#offline-zenn-preview").locator("embed-katex .katex");
  await expect(math).toBeVisible();
  expect(
    await math.evaluate(async ({ ownerDocument }) => {
      const fonts = (await ownerDocument.fonts.ready) as Iterable<BrowserFontFace>;
      return Array.from(fonts).some(
        (font) => font.family.startsWith("KaTeX_") && font.status === "loaded",
      );
    }),
  ).toBe(true);
  await page.reload();
  await expect(page.locator("#root")).not.toBeEmpty();
  await context.setOffline(false);
});
