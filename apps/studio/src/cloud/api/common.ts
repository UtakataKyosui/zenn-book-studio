import { validateSource as validateManuscriptSource } from "@utakatakyosui/zenn-book-core/config";
import { HttpError, slugPattern } from "../github.ts";

export const maxBody = 8 * 1024 * 1024;

export function text(body: string, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
export function json(body: unknown) {
  return Response.json(body);
}
export function required(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, label + "が必要です");
  return value;
}
export function slug(value: unknown) {
  const s = required(value, "ID");
  if (!slugPattern.test(s)) throw new HttpError(400, "IDが正しくありません");
  return s;
}
export async function body(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "JSONが必要です");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      throw new HttpError(413, "原稿が大きすぎます");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "JSONの形式が正しくありません");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new HttpError(400, "JSONオブジェクトが必要です");
  return data as Record<string, unknown>;
}

export function validateSource(id: string, source: string) {
  try {
    validateManuscriptSource(id, source);
  } catch {
    throw new HttpError(
      400,
      `${id}の設定が正しくありません。config.yamlのtitle・chapters、print.yamlの判型・文字列設定を確認してください`,
    );
  }
}
