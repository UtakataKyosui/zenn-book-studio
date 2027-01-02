# development-harness Specification

## Purpose

人とコーディングエージェントが、仕様、境界、状態の遷移を、手元とCIの同じ検査で確かめられるようにする。

## Requirements

### Requirement: 手元とCIで同じ検査を動かす

ハーネスは、OpenSpec、AEL、sTLA+、TLA-ts、react-tla の検査を moon のタスクとして提供し、CIはプルリクエストで同じタスクを動かさなければならない (MUST)。

#### Scenario: どれか1つの検査が失敗する

- **WHEN** 変更がハーネスの検査のどれか1つに通らない
- **THEN** CIの `harness` ジョブと、まとめの `CI` ジョブが失敗する

### Requirement: 道具の版を固定する

ハーネスは、検査に使う道具の版を固定しなければならない (MUST)。ダウンロードした実行ファイルのチェックサムが登録と違うときは、動かさずに失敗しなければならない (MUST)。

#### Scenario: ダウンロードしたファイルが差し替わっている

- **WHEN** 実行ファイルのチェックサムが `harness/tools.json` の値と違う
- **THEN** 道具を入れずにエラーで終わる

### Requirement: モデルの検査が働いていることを確かめる

モデルの検査は、わざと性質を破ったモデルを先に調べ、その違反を見つけられないときは失敗しなければならない (MUST)。

#### Scenario: 検査の道具が違反を見逃す

- **WHEN** わざと壊したモデルの検査が、違反なしで終わる
- **THEN** 本物のモデルを調べる前に、検査が失敗する

### Requirement: 依存の向きを守る

ハーネスは、`.ael/` で禁止した依存を、相対パスとパッケージ名のどちらの import でも見つけなければならない (MUST)。

#### Scenario: 下の層が上の層をパッケージ名で読み込む

- **WHEN** `packages/manuscript` が `@utakatakyosui/zenn-book-core` を import する
- **THEN** `harness:ael` が失敗する

### Requirement: 画面と同じ版のReactを調べる

react-tla の検査は、調べる React と画面が使う React の版が違うときは失敗しなければならない (MUST)。

#### Scenario: 画面のReactだけを上げる

- **WHEN** `apps/studio` の React の版が、ハーネスの React の版と違う
- **THEN** モデルを調べる前に、検査が失敗する
