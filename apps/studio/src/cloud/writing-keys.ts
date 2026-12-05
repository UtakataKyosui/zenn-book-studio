import { cookie, cookieValue, seal, unseal, type CloudEnv, type Session } from "./auth.ts";
import type { KeyedWritingProvider } from "../shared/writing-assist.ts";

const maxAge = 90 * 24 * 60 * 60;
const cookieName = (provider: KeyedWritingProvider, userId: number) =>
  "__Host-studio-writing-" + provider + "-" + userId;

export async function readWritingKey(
  request: Request,
  env: CloudEnv,
  session: Session,
  provider: KeyedWritingProvider,
) {
  if (!session.userId) return null;
  const name = cookieName(provider, session.userId);
  const value = cookieValue(request, name);
  if (!value) return null;
  const saved = await unseal<{ apiKey: string }>(value, env.SESSION_SECRET, name);
  return saved?.apiKey ?? null;
}

export async function writeWritingKey(
  env: CloudEnv,
  userId: number,
  provider: KeyedWritingProvider,
  apiKey: string | null,
) {
  const name = cookieName(provider, userId);
  if (apiKey === null) {
    return cookie(name, "", 0);
  }
  const value = await seal(
    { apiKey, expires: Date.now() + maxAge * 1000 },
    env.SESSION_SECRET,
    name,
  );
  return cookie(name, value, maxAge);
}
