# ライセンス本文

`scripts/third-party-licenses.ts` が `THIRD_PARTY_LICENSES.txt` に載せるライセンス本文です。npm の tarball にライセンスファイルが入っていないパッケージのために、upstream の配布物から取得しています。

| ファイル                              | 対象                                       | 取得元                                                                                                                   |
| ------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `Apache-2.0.txt`                      | ライセンスファイルのない Apache-2.0 の依存 | Apache License 2.0 の原文                                                                                                |
| `boolbase.txt`                        | `boolbase`                                 | [fb55/boolbase](https://github.com/fb55/boolbase) の `LICENSE`（`be0bcd8`）                                              |
| `prh.txt`                             | `prh`                                      | [prh/prh](https://github.com/prh/prh) の `LICENSE`（`61c4105`。依存している 5.4.4 より後に追加）                         |
| `regx.txt`                            | `regx`                                     | [shannonmoeller/regx](https://github.com/shannonmoeller/regx) の `license`（`35873d3`。依存している 1.0.4 より後に追加） |
| `onnxruntime.txt`                     | `onnxruntime-common`、`onnxruntime-web`    | PyPI の `onnxruntime` 1.22.0 の wheel に入っている `onnxruntime/LICENSE`                                                 |
| `onnxruntime-third-party-notices.txt` | `onnxruntime-web`（wasm に含まれる依存）   | 同じ wheel の `onnxruntime/ThirdPartyNotices.txt`                                                                        |

依存を更新して対象のパッケージがライセンスファイルを同梱するようになったら、ここのファイルと `upstreamTexts` から外してください。
