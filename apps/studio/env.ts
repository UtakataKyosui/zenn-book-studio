import { defineEnv, string } from "void/env";

export default defineEnv({
  APP_ORIGIN: string(),
  GITHUB_CLIENT_ID: string(),
  GITHUB_CLIENT_SECRET: string(),
  GITHUB_APP_SLUG: string(),
  SESSION_SECRET: string(),
  CLOUDFLARE_CLIENT_ID: string(),
  CLOUDFLARE_CLIENT_SECRET: string(),
  CSP_MODE: string().optional(),
});
