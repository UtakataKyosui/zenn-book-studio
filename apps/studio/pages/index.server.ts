import { defineHandler, defineHead } from "void";
import type { CloudEnv } from "../src/cloud/auth.ts";
import "../src/cloud/route-context.ts";
import { errorResponse, route } from "../src/cloud/worker.ts";

// og:url and og:image are relative. Void makes them absolute with the request's origin, which a
// prerender does not know.
export const prerender = false;

/** The signed-in user gets the app's index.html, as at the other screens' URLs. */
export const loader = defineHandler(async (c) => {
  const session = c.get("githubSession");
  if (!session) return {};
  return route(c.req.raw, c.env as unknown as CloudEnv, session, (error) => {
    c.set("failure", error);
    return errorResponse(error);
  });
});

const description = "Zenn の記事と本をブラウザで書き、プレビューし、GitHub に保存する執筆スタジオ";

export const head = defineHead(() => ({
  title: "原稿スタジオ",
  htmlAttrs: { lang: "ja" },
  meta: [
    { charset: "UTF-8" },
    { name: "viewport", content: "width=device-width, initial-scale=1.0" },
    { name: "description", content: description },
    { name: "theme-color", content: "#2457d6" },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "原稿スタジオ" },
    { property: "og:title", content: "原稿スタジオ" },
    { property: "og:description", content: description },
    { property: "og:url", content: "/" },
    { property: "og:image", content: "/og-image.png" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: "原稿スタジオ" },
    { name: "twitter:card", content: "summary_large_image" },
  ],
  link: [
    { rel: "manifest", href: "/manifest.webmanifest" },
    { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
    { rel: "apple-touch-icon", href: "/icon-192.png" },
    { rel: "stylesheet", href: "/assets/noto-sans-jp-5.3.1/index.css" },
  ],
}));
