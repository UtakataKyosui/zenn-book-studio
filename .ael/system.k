import ael
import ael.impl
import ael.ref

# パッケージの依存の向きと、その理由を書きます。
# 新しいパッケージは、ここに部品と owns を足します。

ael.Decision("layered_packages") {
    title = "CMS本体と、ほかのCMSでも使える処理を分ける"
    statement = "依存の向きを studio → mcp → core → manuscript に限り、逆向きに依存しない。"
    rationale = "core と manuscript は単独でnpmに配布し、ほかのCMSにも組み込めるようにしている。画面やサーバーに依存すると、単独では使えなくなる。"
    governs = [
        ref.component("manuscript")
        ref.component("core")
        ref.component("mcp")
        ref.component("studio_client")
        ref.component("studio_server")
        ref.component("studio_cloud")
    ]
}

ael.Decision("generic_github_store") {
    title = "GitHubの保管先はZennを知らない"
    statement = "github-content-store は、このリポジトリのほかのパッケージに依存しない。"
    rationale = "GitHubリポジトリをコンテンツの保管先にする汎用ライブラリとして配布している。"
    governs = [ref.component("github_content_store")]
}

ael.Decision("client_over_http") {
    title = "画面は原稿APIだけを通して保存先を使う"
    statement = "画面は shared の型とAPIだけを知り、ローカルのサーバーとCloudflare Workersの実装を読み込まない。"
    rationale = "同じ画面を、ローカル版とオンライン版の両方で使う。"
    governs = [ref.component("studio_client"), ref.component("studio_shared")]
}

ael.Component("manuscript") {
    title = "Zenn記法の変換"
    statement = "YAMLヘッダーの分離、Zenn記法の保護と復元、紙面向けの変換を、ブラウザとNode.jsの両方で行う。"
    forbids = [
        ael.Forbid(ref.component("core")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("core_package")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("mcp")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("mcp_package")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("studio")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("studio_package")) { per = [ref.decision("layered_packages")] }
    ]
}

ael.Component("core") {
    title = "原稿の読み書きと組版"
    statement = "原稿ディレクトリの読み書き、ZennのHTML生成、Typstによる本文PDFの組版を行う。"
    uses = [ael.Use(ref.component("manuscript_package")) { purpose = "原稿を解析し、紙面向けに変換する。" }]
    forbids = [
        ael.Forbid(ref.component("mcp")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("mcp_package")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("studio")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("studio_package")) { per = [ref.decision("layered_packages")] }
    ]
}

ael.Component("github_content_store") {
    title = "GitHubの保管先"
    statement = "GitHubリポジトリの読み書きを fetch だけで行い、競合を上書きしない。"
    forbids = [
        ael.Forbid(ref.component("manuscript")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("manuscript_package")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("core")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("core_package")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("mcp")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("mcp_package")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("studio")) { per = [ref.decision("generic_github_store")] }
        ael.Forbid(ref.component("studio_package")) { per = [ref.decision("generic_github_store")] }
    ]
}

ael.Component("mcp") {
    title = "MCPサーバー"
    statement = "AI執筆補助と校正の手順を、MCPクライアントに渡す。"
    uses = [
        ael.Use(ref.component("core_package")) { purpose = "原稿を読む。" }
        ael.Use(ref.component("manuscript_package")) { purpose = "校正の手引きと原稿の解析を使う。" }
    ]
    forbids = [
        ael.Forbid(ref.component("studio")) { per = [ref.decision("layered_packages")] }
        ael.Forbid(ref.component("studio_package")) { per = [ref.decision("layered_packages")] }
    ]
}

ael.Component("studio") {
    title = "Studio"
    statement = "CMSの画面と、原稿APIを返すサーバー。"
}

ael.Component("studio_shared") {
    parent = ref.component("studio")
    title = "画面とサーバーの共通部分"
    statement = "APIの型と、画面、ローカル版、オンライン版で同じ結果にする処理を持つ。"
    uses = [
        ael.Use(ref.component("core_package")) { purpose = "原稿と設定の型を使う。" }
        ael.Use(ref.component("manuscript_package")) { purpose = "原稿を解析する。" }
    ]
    forbids = [
        ael.Forbid(ref.component("studio_client")) { per = [ref.decision("client_over_http")] }
        ael.Forbid(ref.component("studio_server")) { per = [ref.decision("client_over_http")] }
        ael.Forbid(ref.component("studio_cloud")) { per = [ref.decision("client_over_http")] }
    ]
}

ael.Component("studio_client") {
    parent = ref.component("studio")
    title = "画面"
    statement = "原稿APIを呼び、編集とプレビューを表示する。"
    uses = [
        ael.Use(ref.component("studio_shared")) { purpose = "APIの型と共通の処理を使う。" }
        ael.Use(ref.component("manuscript_package")) { purpose = "編集中のZenn記法を保護する。" }
        ael.Use(ref.component("core_package")) { purpose = "ブラウザ内でプレビューとPDFを作る。" }
        ael.Use(ref.component("mcp_package")) { purpose = "MCPの案内に使う。" }
    ]
    forbids = [
        ael.Forbid(ref.component("studio_server")) { per = [ref.decision("client_over_http")] }
        ael.Forbid(ref.component("studio_cloud")) { per = [ref.decision("client_over_http")] }
    ]
}

ael.Component("studio_server") {
    parent = ref.component("studio")
    title = "ローカル版のサーバー"
    statement = "127.0.0.1 で画面と原稿APIを返し、手元の原稿ファイルを読み書きする。"
    uses = [
        ael.Use(ref.component("studio_shared")) { purpose = "APIの型と共通の処理を使う。" }
        ael.Use(ref.component("core_package")) { purpose = "原稿を読み書きし、PDFを作る。" }
        ael.Use(ref.component("manuscript_package")) { purpose = "原稿を解析する。" }
        ael.Use(ref.component("mcp_package")) { purpose = "zenn-book-studio mcp で起動する。" }
    ]
    forbids = [
        ael.Forbid(ref.component("studio_cloud")) { reason = "ローカル版はCloudflareのアカウントがなくても動く。" }
        ael.Forbid(ref.component("studio_client")) { reason = "サーバーは、ビルド済みの画面をファイルとして返すだけにする。" }
    ]
}

ael.Component("studio_cloud") {
    parent = ref.component("studio")
    title = "オンライン版のサーバー"
    statement = "Cloudflare Workersで、GitHubにある原稿の読み書きとログインを扱う。"
    uses = [
        ael.Use(ref.component("studio_shared")) { purpose = "APIの型と共通の処理を使う。" }
        ael.Use(ref.component("studio_server")) { purpose = "AI執筆補助の処理を共有する。" }
        ael.Use(ref.component("studio_client")) { purpose = "ウェルカム画面をサーバーで描画する。" }
        ael.Use(ref.component("github_content_store_package")) { purpose = "GitHubの原稿を読み書きする。" }
        ael.Use(ref.component("core_package")) { purpose = "原稿を解析する。" }
        ael.Use(ref.component("manuscript_package")) { purpose = "原稿を解析する。" }
        ael.Use(ref.component("mcp_package")) { purpose = "リモートのMCPサーバーを返す。" }
    ]
}

ael.Decision("desktop_runs_the_server") {
    title = "デスクトップアプリは、ビルド済みのStudioを動かすだけにする"
    statement = "desktop は Studio とほかのパッケージのソースを読み込まず、サーバーのプロセスと、画面との決まった合図だけでつながる。"
    rationale = "原稿の規則を2か所で保たず、コマンドで使うときと動きを同じにする。"
    governs = [ref.component("desktop")]
}

ael.Component("desktop") {
    title = "デスクトップアプリ"
    statement = "Studioのローカル版のサーバーと、ウィンドウ、ダイアログを管理する。"
    uses = [ael.Use(ref.component("repository_tools")) { purpose = "オンライン版と同じ、ハッシュを固定したフォントを同梱する。" }]
    forbids = [
        ael.Forbid(ref.component(name)) { per = [ref.decision("desktop_runs_the_server")] }
        for name in [
            "studio_client", "studio_server", "studio_shared", "studio_cloud", "studio_package"
            "core", "core_package", "manuscript", "manuscript_package", "mcp", "mcp_package"
            "github_content_store", "github_content_store_package"
        ]
    ]
}

ael.Component("repository_tools") {
    title = "ビルドと開発の補助"
    statement = "ライセンスの収集、CIの判定、開発ハーネスの検査、画面のE2Eテストを行う。製品には入らない。"
}

# AEL はワークスペース内のパッケージ名の import を、ソースに結び付けられません。
# そのため、公開している入口を外部の依存として書き、境界の検査に含めます。

ael.Component("manuscript_package") {
    title = "@utakatakyosui/zenn-manuscript"
    statement = "manuscript をパッケージ名で読み込むときの入口。"
    external = True
}

ael.Component("core_package") {
    title = "@utakatakyosui/zenn-book-core"
    statement = "core をパッケージ名で読み込むときの入口。"
    external = True
}

ael.Component("mcp_package") {
    title = "@utakatakyosui/zenn-book-mcp"
    statement = "mcp をパッケージ名で読み込むときの入口。"
    external = True
}

ael.Component("github_content_store_package") {
    title = "@utakatakyosui/github-content-store"
    statement = "github_content_store をパッケージ名で読み込むときの入口。"
    external = True
}

ael.Component("studio_package") {
    title = "@utakatakyosui/zenn-book-studio"
    statement = "studio をパッケージ名で読み込むときの入口。"
    external = True
}

impl.Bind(ref.component("manuscript")) { owns = [impl.glob("packages/manuscript/**")] }
impl.Bind(ref.component("core")) { owns = [impl.glob("packages/core/**")] }
impl.Bind(ref.component("github_content_store")) { owns = [impl.glob("packages/github-content-store/**")] }
impl.Bind(ref.component("mcp")) { owns = [impl.glob("packages/mcp/**")] }
impl.Bind(ref.component("studio_shared")) { owns = [impl.glob("apps/studio/src/shared/**")] }
impl.Bind(ref.component("studio_client")) { owns = [impl.glob("apps/studio/src/client/**")] }
impl.Bind(ref.component("studio_server")) { owns = [impl.glob("apps/studio/src/server/**")] }
impl.Bind(ref.component("studio_cloud")) {
    owns = [
        impl.glob("apps/studio/src/cloud/**")
        impl.glob("apps/studio/routes/**")
        impl.glob("apps/studio/pages/**")
        impl.glob("apps/studio/middleware/**")
        impl.glob("apps/studio/durable-objects/**")
        impl.glob("apps/studio/env.ts")
    ]
}
impl.Bind(ref.component("desktop")) { owns = [impl.glob("apps/desktop/**")] }
impl.Bind(ref.component("repository_tools")) {
    owns = [impl.glob("scripts/**"), impl.glob("apps/studio/scripts/**"), impl.glob("harness/**"), impl.glob("apps/studio/e2e/**")]
}
impl.Bind(ref.component("manuscript_package")) { packages = ["@utakatakyosui/zenn-manuscript"] }
impl.Bind(ref.component("core_package")) { packages = ["@utakatakyosui/zenn-book-core"] }
impl.Bind(ref.component("mcp_package")) { packages = ["@utakatakyosui/zenn-book-mcp"] }
impl.Bind(ref.component("github_content_store_package")) { packages = ["@utakatakyosui/github-content-store"] }
impl.Bind(ref.component("studio_package")) { packages = ["@utakatakyosui/zenn-book-studio"] }
