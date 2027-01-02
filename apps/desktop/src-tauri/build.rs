fn main() {
    // 一覧にしたコマンドは、capability で許した画面からしか呼び出せません。
    let commands =
        tauri_build::AppManifest::new().commands(&["answer_unsaved", "save_pdf", "open_pdf"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("Tauri の設定を読めません");
}
