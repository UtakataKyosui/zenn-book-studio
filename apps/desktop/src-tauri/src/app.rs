//! 状態機械の指示を、ウィンドウ、ダイアログ、サーバーのプロセスに伝えます。

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::Duration;
use std::{env, fs, io, thread};

use tauri::ipc::{InvokeBody, Request};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

use crate::lifecycle::{CheckId, Effect, Event, Generation, Lifecycle, PageAnswer};
use crate::server::{News, Runtime, Server};
use crate::settings::{self, LastFolder};

/// アプリ専用のポートです。画面の設定はポートごとに分かれるので、変えると設定が見えなくなります。
/// `capabilities/editor.json` と合わせます。
const PORT: u16 = 43117;
const WINDOW: &str = "main";
/// 画面が未保存かどうかを答えるのを待つ時間です。
const PAGE_ANSWER: Duration = Duration::from_secs(3);

/// アプリのどこからでも、状態機械にイベントを送る口です。
struct Events(Sender<Event>);

impl Events {
    fn send(&self, event: Event) {
        // 受け手は、アプリが終わるときだけいなくなります。
        let _ = self.0.send(event);
    }
}

fn send(app: &AppHandle, event: Event) {
    app.state::<Events>().send(event);
}

/// 画面からの、未保存の編集があるかの返事です。
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri のコマンドは State を値で受け取ります"
)]
fn answer_unsaved(events: State<'_, Events>, id: CheckId, unsaved: bool) {
    let answer = if unsaved {
        PageAnswer::Unsaved
    } else {
        PageAnswer::Saved
    };
    events.send(Event::PageAnswered(id, answer));
}

/// 保存場所を選んでもらい、PDF を書き込みます。取り消すと `false` を返します。
#[tauri::command]
async fn save_pdf(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let (name, bytes) = pdf(&request)?;
    let (chosen, choice) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("PDF を保存")
        .add_filter("PDF", &["pdf"])
        .set_file_name(&name)
        .save_file(move |path| {
            let _ = chosen.send(path);
        });
    let path = tauri::async_runtime::spawn_blocking(move || choice.recv().ok().flatten())
        .await
        .map_err(|error| error.to_string())?;
    let Some(path) = path else { return Ok(false) };
    let path = path.into_path().map_err(|error| error.to_string())?;
    fs::write(path, bytes).map_err(|error| format!("PDF を保存できません: {error}"))?;
    Ok(true)
}

/// PDF を一時ファイルに書き、OS の既定のアプリで開きます。
#[tauri::command]
async fn open_pdf(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (name, bytes) = pdf(&request)?;
    let write = || -> io::Result<PathBuf> {
        let directory = app
            .path()
            .app_cache_dir()
            .map_err(io::Error::other)?
            .join("pdf");
        fs::create_dir_all(&directory)?;
        let path = directory.join(name);
        fs::write(&path, bytes)?;
        Ok(path)
    };
    let path = write().map_err(|error| format!("PDF を書き込めません: {error}"))?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| format!("PDF を開けません: {error}"))
}

/// 画面が送った PDF と、そのファイル名を取り出します。
fn pdf(request: &Request<'_>) -> Result<(String, Vec<u8>), String> {
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok());
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        // WebView によっては、バイト列が数の配列で届きます。
        InvokeBody::Json(value) => {
            serde_json::from_value(value.clone()).map_err(|error| error.to_string())?
        }
    };
    if !bytes.starts_with(b"%PDF-") {
        return Err("PDF ではありません".into());
    }
    Ok((pdf_name(name.unwrap_or_default()), bytes))
}

/// フォルダーの外に書かせないよう、本のスラッグに使える文字だけを残します。
fn pdf_name(name: &str) -> String {
    let stem: String = name
        .trim_end_matches(".pdf")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .collect();
    format!("{}.pdf", if stem.is_empty() { "book" } else { &stem })
}

/// 画面から外部へのリンクを、別のウィンドウの要求に変えます。要求は `on_new_window` が受け取ります。
/// `on_navigation` は画面の移動と `iframe` の読み込みを区別できず、そこで開くと、
/// 記事に埋め込んだページを読み込むたびにブラウザーが開いてしまいます。
const OPEN_LINKS_OUTSIDE: &str = r#"
addEventListener("click", (event) => {
  const link = event.target instanceof Element && event.target.closest("a[href]");
  if (!link || event.defaultPrevented || !/^(https?|mailto):$/.test(link.protocol)) return;
  if (link.origin === location.origin) return;
  event.preventDefault();
  window.open(link.href, "_blank");
});
"#;

/// 画面や `iframe` が読み込んでよい種類の URL かを調べます。
fn may_load(url: &Url) -> bool {
    matches!(
        url.scheme(),
        "http" | "https" | "tauri" | "about" | "blob" | "data"
    )
}

/// アプリ自身の画面かを調べます。
fn is_own_page(url: &Url) -> bool {
    match url.scheme() {
        "http" => match url.host_str() {
            Some("127.0.0.1") => url.port() == Some(PORT),
            host => host == Some("tauri.localhost"),
        },
        "tauri" | "about" => true,
        _ => false,
    }
}

fn open_outside(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn open_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let popup = app.clone();
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::default())
        .title("Zenn Book Studio")
        .inner_size(1280.0, 860.0)
        .min_inner_size(480.0, 480.0)
        .initialization_script(OPEN_LINKS_OUTSIDE)
        .on_navigation(may_load)
        .on_page_load(|window, payload| {
            // 埋め込んだページが、画面ごと外部へ移すこともできます。そのときは編集画面に戻します。
            if payload.event() == PageLoadEvent::Started && !is_own_page(payload.url()) {
                open_outside(window.app_handle(), payload.url());
                if let Ok(editor) = Url::parse(&format!("http://127.0.0.1:{PORT}/")) {
                    let _ = window.navigate(editor);
                }
            }
        })
        .on_new_window(move |url, _| {
            open_outside(&popup, &url);
            NewWindowResponse::Deny
        })
        .build()
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let separator = || PredefinedMenuItem::separator(app);
    let file = Submenu::with_items(
        app,
        "ファイル",
        true,
        &[
            &MenuItem::with_id(app, "open", "フォルダーを開く…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, "restart", "サーバーを再起動", true, None::<&str>)?,
            &separator()?,
            &MenuItem::with_id(app, "quit", "終了", true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let menu = Menu::with_items(app, &[&file])?;
    // macOS では、このメニューがないとコピーと貼り付けのキーが効きません。
    // ほかの OS では、エディタのキー操作を奪わないように付けません。
    if cfg!(target_os = "macos") {
        menu.append(&Submenu::with_items(
            app,
            "編集",
            true,
            &[
                &PredefinedMenuItem::undo(app, Some("元に戻す"))?,
                &PredefinedMenuItem::redo(app, Some("やり直す"))?,
                &separator()?,
                &PredefinedMenuItem::cut(app, Some("切り取り"))?,
                &PredefinedMenuItem::copy(app, Some("コピー"))?,
                &PredefinedMenuItem::paste(app, Some("貼り付け"))?,
                &PredefinedMenuItem::select_all(app, Some("すべて選択"))?,
            ],
        )?)?;
    }
    Ok(menu)
}

fn settings_file(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_config_dir()?.join("settings.json"))
}

fn pick_folder(app: &AppHandle) {
    let handle = app.clone();
    let mut picker = app.dialog().file().set_title("原稿のフォルダーを選ぶ");
    // 前回のフォルダーの隣から選べるようにします。
    let last = settings_file(app).map(|file| settings::last_folder(&file));
    let nearby = match last {
        Ok(LastFolder::Found(folder) | LastFolder::Missing(folder)) => folder
            .parent()
            .filter(|parent| parent.is_dir())
            .map(Path::to_owned),
        _ => app.path().home_dir().ok(),
    };
    if let Some(directory) = nearby {
        picker = picker.set_directory(directory);
    }
    picker.pick_folder(move |folder| {
        let folder = folder.and_then(|folder| folder.into_path().ok());
        send(
            &handle,
            folder.map_or(Event::FolderCancelled, Event::FolderChosen),
        );
    });
}

/// イベントを 1 つずつ処理します。このスレッドだけが、状態機械とサーバーに触れます。
struct Driver {
    app: AppHandle,
    window: WebviewWindow,
    splash: Url,
    runtime: Runtime,
    settings: PathBuf,
    lifecycle: Lifecycle,
    server: Option<Server>,
    last_log: Receiver<String>,
    log: Sender<String>,
}

impl Driver {
    fn run(mut self, events: &Receiver<Event>) {
        for event in events {
            for effect in self.lifecycle.handle(event) {
                self.perform(effect);
            }
        }
    }

    fn perform(&mut self, effect: Effect) {
        match effect {
            Effect::StartServer(generation, folder) => self.start_server(generation, &folder),
            Effect::StopServer(_) => {
                if let Some(server) = &mut self.server {
                    server.stop();
                }
            }
            Effect::OpenEditor => {
                if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{PORT}/")) {
                    self.navigate(url);
                }
            }
            Effect::ShowSplash => {
                // 確認は済んでいるので、画面の beforeunload で重ねて聞きません。
                self.tell_page("studio-desktop-leave", None);
                self.navigate(self.splash.clone());
            }
            Effect::AskPage(id) => {
                self.tell_page("studio-desktop-check", Some(id));
                let app = self.app.clone();
                thread::spawn(move || {
                    thread::sleep(PAGE_ANSWER);
                    send(&app, Event::PageAnswered(id, PageAnswer::Unsaved));
                });
            }
            Effect::ResumePage => self.tell_page("studio-desktop-resume", None),
            Effect::ConfirmDiscard => self.ask(
                "保存していない編集があります。破棄して続けますか？",
                ("破棄する", "編集に戻る"),
                (Event::DiscardConfirmed, Event::DiscardCancelled),
            ),
            Effect::OfferRestart => self.offer_restart(
                "原稿を読み書きするサーバーが止まりました。再起動するまで保存できません。",
                ("再起動する", "あとで"),
            ),
            Effect::OfferRetry => self.offer_restart(
                "原稿を読み書きするサーバーを起動できませんでした。",
                ("もう一度試す", "終了する"),
            ),
            Effect::Exit => self.app.exit(0),
        }
    }

    fn start_server(&mut self, generation: Generation, folder: &Path) {
        if let Err(error) = settings::remember_folder(&self.settings, folder) {
            eprintln!("前回のフォルダーを記録できません: {error}");
        }
        let (app, log) = (self.app.clone(), self.log.clone());
        match self.runtime.command(folder, PORT) {
            Ok(command) => {
                self.server = Some(Server::start(&command, move |news| match news {
                    News::Ready => send(&app, Event::ServerReady(generation)),
                    News::Exited(last) => {
                        let _ = log.send(last);
                        send(&app, Event::ServerExited(generation));
                    }
                }));
            }
            Err(error) => {
                let _ = log.send(error.to_string());
                send(&app, Event::ServerExited(generation));
            }
        }
    }

    fn offer_restart(&self, message: &str, labels: (&str, &str)) {
        let log = self.last_log.try_iter().last().unwrap_or_default();
        let reason = if log.contains("EADDRINUSE") {
            format!(
                "別のプログラムがポート {PORT} を使っています。終了してから、もう一度お試しください。"
            )
        } else {
            log
        };
        self.ask(
            &format!("{message}\n\n{reason}"),
            labels,
            (Event::RestartAccepted, Event::RestartDeclined),
        );
    }

    fn ask(&self, message: &str, (yes, no): (&str, &str), (accepted, declined): (Event, Event)) {
        let app = self.app.clone();
        self.app
            .dialog()
            .message(message)
            .title("Zenn Book Studio")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(yes.into(), no.into()))
            .parent(&self.window)
            .show(move |yes| send(&app, if yes { accepted } else { declined }));
    }

    fn navigate(&self, url: Url) {
        if let Err(error) = self.window.navigate(url) {
            eprintln!("画面を開けません: {error}");
        }
    }

    /// 画面にイベントを送ります。受け取る側は `apps/studio/src/client/lib/desktop.ts` です。
    fn tell_page(&self, name: &str, id: Option<CheckId>) {
        let detail = serde_json::json!(id);
        let script =
            format!("window.dispatchEvent(new CustomEvent('{name}', {{ detail: {detail} }}))");
        if let Err(error) = self.window.eval(script) {
            eprintln!("画面に伝えられません: {error}");
        }
    }
}

fn runtime(app: &AppHandle) -> tauri::Result<Runtime> {
    // 開発中は、大きな同梱物をビルドのたびに写さずに使います。
    if cfg!(debug_assertions)
        && let Some(directory) = env::var_os("ZENN_BOOK_RUNTIME")
    {
        return Ok(Runtime::new(directory));
    }
    Ok(Runtime::new(app.path().resource_dir()?.join("runtime")))
}

fn setup(app: &AppHandle, events: Receiver<Event>) -> tauri::Result<()> {
    app.set_menu(menu(app)?)?;
    let window = open_window(app)?;
    let settings = settings_file(app)?;
    match settings::last_folder(&settings) {
        LastFolder::Found(folder) => send(app, Event::FolderChosen(folder)),
        LastFolder::None => pick_folder(app),
        LastFolder::Missing(folder) => {
            let handle = app.clone();
            app.dialog()
                .message(format!(
                    "前回のフォルダーが見つかりません。\n\n{}",
                    folder.display()
                ))
                .title("Zenn Book Studio")
                .buttons(MessageDialogButtons::OkCustom("フォルダーを選ぶ".into()))
                .parent(&window)
                .show(move |_| pick_folder(&handle));
        }
    }
    let (log, last_log) = mpsc::channel();
    let driver = Driver {
        app: app.clone(),
        splash: window.url()?,
        window,
        runtime: runtime(app)?,
        settings,
        lifecycle: Lifecycle::new(),
        server: None,
        last_log,
        log,
    };
    thread::spawn(move || driver.run(&events));
    Ok(())
}

pub fn run() {
    let (sender, events) = mpsc::channel();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window(WINDOW) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            // 標準の動きは、画面に許していない操作を呼ぶので、リンクを押しても何も起きません。
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .manage(Events(sender))
        .invoke_handler(tauri::generate_handler![answer_unsaved, save_pdf, open_pdf])
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => pick_folder(app),
            "restart" => send(app, Event::RestartAccepted),
            "quit" => send(app, Event::QuitRequested),
            _ => {}
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                send(window.app_handle(), Event::QuitRequested);
            }
        })
        .setup(move |app| Ok(setup(app.handle(), events)?))
        .build(tauri::generate_context!())
        .expect("アプリを起動できません")
        .run(|app, event| {
            // `code` があるのは、状態機械が終了を決めたときだけです。
            if let RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
                send(app, Event::QuitRequested);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_names_stay_inside_the_folder() {
        assert_eq!(pdf_name("my-book_1.pdf"), "my-book_1.pdf");
        assert_eq!(pdf_name("../../etc/passwd"), "etcpasswd.pdf");
        assert_eq!(pdf_name("原稿.pdf"), "book.pdf");
    }

    #[test]
    fn only_the_studio_counts_as_the_own_page() {
        let own = |url: &str| is_own_page(&Url::parse(url).unwrap());
        assert!(own("http://127.0.0.1:43117/books/demo/intro"));
        assert!(own("tauri://localhost/index.html"));
        assert!(!own("http://127.0.0.1:8000/"));
        assert!(!own("http://127.0.0.1.example.com:43117/"));
        assert!(!own("https://zenn.dev/"));
    }

    #[test]
    fn local_files_are_never_loaded() {
        let loads = |url: &str| may_load(&Url::parse(url).unwrap());
        assert!(loads("https://embed.zenn.studio/card"));
        assert!(!loads("file:///etc/passwd"));
        assert!(!loads("javascript:alert(1)"));
    }

    #[test]
    fn the_capability_allows_only_this_port() {
        let text = include_str!("../capabilities/editor.json");
        let capability: serde_json::Value = serde_json::from_str(text).unwrap();
        assert_eq!(
            capability["remote"]["urls"],
            serde_json::json!([format!("http://127.0.0.1:{PORT}")])
        );
    }
}
