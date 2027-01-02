[package]
name = "zenn_book_studio"
edition = "v0.13.3"
version = "0.1.0"

[dependencies]
ael = { path = ".gen/ael" }
packs = { path = ".gen/packs" }

[ael]
# 取り込んだスキル、設定ファイル、検査用のモデルは、境界の検査の対象外です。
ignore = [
  ".agents/**",
  ".claude/**",
  "**/*.config.ts",
  "apps/studio/src/client/lib/lint-modules.d.ts",
  "harness/canary/**",
  "specs/**",
]
