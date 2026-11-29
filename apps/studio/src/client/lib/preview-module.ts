/** A failed import must never reload the editor and discard unsaved manuscripts. */
export async function loadPreviewModule() {
  try {
    return await import("./browser-preview");
  } catch {
    throw Error(
      "プレビュー用ファイルを読み込めませんでした。通信状況を確認してください。更新後に発生した場合は、未保存の原稿を退避してからアプリのタブをすべて閉じ、開き直してください。",
    );
  }
}
