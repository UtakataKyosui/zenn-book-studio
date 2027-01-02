import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checked } from "./node-archive.mjs";

test("チェックサムが違う配布物を使わない", () => {
  const bytes = Buffer.from("node");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  assert.equal(checked(bytes, sha256, "node"), bytes);
  assert.throws(() => checked(Buffer.from("nodf"), sha256, "node"), /チェックサム/);
});
