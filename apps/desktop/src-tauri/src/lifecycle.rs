//! 起動、フォルダーの切り替え、終了、異常終了の順番を決める状態機械です。
//!
//! OS には触れません。[`Lifecycle::handle`] がイベントを受け取り、行うことを [`Effect`] で返します。
//! 同じ動きのモデルが `specs/tla/DesktopLifecycle.tla` にあります。片方を変えたら、もう片方も直します。

use std::path::PathBuf;

/// 起動したサーバーの世代です。遅れて届いた、前のサーバーの知らせを見分けます。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Generation(u32);

/// 未保存の確認の番号です。取り消した確認への、遅れた返事を見分けます。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct CheckId(u32);

/// 画面に、未保存の編集があるかを聞いた結果です。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PageAnswer {
    /// 保存済み。画面は、答えると同時に入力を止めています。
    Saved,
    /// 未保存の編集がある、または時間内に返事がありません。
    Unsaved,
}

/// 確認が済んだ後にすることです。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    Quit,
    Open(PathBuf),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// 起動した直後、または切り替えで、利用者がフォルダーを選びました。
    FolderChosen(PathBuf),
    /// フォルダーの選択を取り消しました。
    FolderCancelled,
    /// ウィンドウを閉じる、またはアプリを終了する操作です。
    QuitRequested,
    ServerReady(Generation),
    ServerExited(Generation),
    PageAnswered(CheckId, PageAnswer),
    DiscardConfirmed,
    DiscardCancelled,
    RestartAccepted,
    RestartDeclined,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    StartServer(Generation, PathBuf),
    StopServer(Generation),
    /// サーバーの編集画面を開きます。
    OpenEditor,
    /// 編集画面を片付けて、起動中の画面を出します。
    ShowSplash,
    AskPage(CheckId),
    /// 画面の入力を再開します。
    ResumePage,
    ConfirmDiscard,
    /// 編集画面を残したまま、サーバーの再起動を勧めます。
    OfferRestart,
    /// 編集画面をまだ開けていません。もう一度試すか、終了するかを聞きます。
    OfferRetry,
    Exit,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Phase {
    /// 最初のフォルダーを選んでいます。
    Choosing,
    Starting,
    Running,
    Stopping(Target),
    /// サーバーが、終了を頼んでいないのに止まりました。
    Crashed,
    Quit,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Check {
    None,
    Page(CheckId, Target),
    User(Target),
}

#[derive(Debug)]
pub struct Lifecycle {
    phase: Phase,
    check: Check,
    generation: Generation,
    last_check: CheckId,
    folder: PathBuf,
    editor_open: bool,
}

impl Lifecycle {
    pub fn new() -> Self {
        Self {
            phase: Phase::Choosing,
            check: Check::None,
            generation: Generation(0),
            last_check: CheckId(0),
            folder: PathBuf::new(),
            editor_open: false,
        }
    }

    /// イベントを 1 つ処理し、行うことを順番に返します。
    pub fn handle(&mut self, event: Event) -> Vec<Effect> {
        match event {
            Event::FolderChosen(folder) => match self.phase {
                Phase::Choosing => self.start(folder),
                Phase::Running | Phase::Crashed => self.request(Target::Open(folder)),
                Phase::Starting | Phase::Stopping(_) | Phase::Quit => vec![],
            },
            Event::FolderCancelled => match self.phase {
                Phase::Choosing => self.request(Target::Quit),
                _ => vec![],
            },
            Event::QuitRequested => match &mut self.phase {
                Phase::Stopping(target) => {
                    *target = Target::Quit;
                    vec![]
                }
                Phase::Quit => vec![],
                _ => self.request(Target::Quit),
            },
            Event::ServerReady(generation) => self.server_ready(generation),
            Event::ServerExited(generation) => self.server_exited(generation),
            Event::PageAnswered(id, answer) => self.page_answered(id, answer),
            Event::DiscardConfirmed => match self.take_user_check() {
                Some(target) => self.leave(target),
                None => vec![],
            },
            Event::DiscardCancelled => match self.take_user_check() {
                Some(_) if self.phase == Phase::Crashed => {
                    vec![Effect::ResumePage, Effect::OfferRestart]
                }
                Some(_) => vec![Effect::ResumePage],
                None => vec![],
            },
            Event::RestartAccepted => match (&self.phase, &self.check) {
                (Phase::Crashed, Check::None) => self.start(self.folder.clone()),
                _ => vec![],
            },
            // 編集画面があれば、内容を写し取れるように残します。
            Event::RestartDeclined => match (&self.phase, self.editor_open) {
                (Phase::Crashed, false) => self.request(Target::Quit),
                _ => vec![],
            },
        }
    }

    fn start(&mut self, folder: PathBuf) -> Vec<Effect> {
        self.generation = Generation(self.generation.0 + 1);
        self.phase = Phase::Starting;
        self.folder.clone_from(&folder);
        vec![Effect::StartServer(self.generation, folder)]
    }

    /// 編集画面があれば、未保存かを確かめてから `target` に進みます。
    fn request(&mut self, target: Target) -> Vec<Effect> {
        if self.check != Check::None {
            return vec![];
        }
        if !self.editor_open {
            return self.leave(target);
        }
        self.last_check = CheckId(self.last_check.0 + 1);
        self.check = Check::Page(self.last_check, target);
        vec![Effect::AskPage(self.last_check)]
    }

    fn page_answered(&mut self, id: CheckId, answer: PageAnswer) -> Vec<Effect> {
        let target = match std::mem::replace(&mut self.check, Check::None) {
            Check::Page(asked, target) if asked == id => target,
            other => {
                self.check = other;
                return vec![];
            }
        };
        match answer {
            PageAnswer::Saved => self.leave(target),
            PageAnswer::Unsaved => {
                self.check = Check::User(target);
                vec![Effect::ConfirmDiscard]
            }
        }
    }

    fn take_user_check(&mut self) -> Option<Target> {
        match std::mem::replace(&mut self.check, Check::None) {
            Check::User(target) => Some(target),
            other => {
                self.check = other;
                None
            }
        }
    }

    /// 確認が済んだので、編集画面を片付けます。動いているサーバーは、終わるのを待ちます。
    fn leave(&mut self, target: Target) -> Vec<Effect> {
        let mut effects = Vec::new();
        if self.editor_open {
            self.editor_open = false;
            effects.push(Effect::ShowSplash);
        }
        if matches!(self.phase, Phase::Starting | Phase::Running) {
            self.phase = Phase::Stopping(target);
            effects.push(Effect::StopServer(self.generation));
        } else {
            effects.extend(self.proceed(target));
        }
        effects
    }

    fn proceed(&mut self, target: Target) -> Vec<Effect> {
        match target {
            Target::Quit => {
                self.phase = Phase::Quit;
                vec![Effect::Exit]
            }
            Target::Open(folder) => self.start(folder),
        }
    }

    fn server_ready(&mut self, generation: Generation) -> Vec<Effect> {
        if generation != self.generation || self.phase != Phase::Starting {
            return vec![];
        }
        self.phase = Phase::Running;
        // 途中で止まったサーバーの再起動では、編集中の画面をそのまま使います。
        if self.editor_open {
            return vec![];
        }
        self.editor_open = true;
        vec![Effect::OpenEditor]
    }

    fn server_exited(&mut self, generation: Generation) -> Vec<Effect> {
        if generation != self.generation {
            return vec![];
        }
        match std::mem::replace(&mut self.phase, Phase::Crashed) {
            Phase::Stopping(target) => self.proceed(target),
            // 未保存の確認が終わるまで、再起動の案内を重ねません。
            Phase::Starting | Phase::Running if self.check != Check::None => vec![],
            Phase::Starting | Phase::Running if self.editor_open => vec![Effect::OfferRestart],
            Phase::Starting | Phase::Running => vec![Effect::OfferRetry],
            other => {
                self.phase = other;
                vec![]
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{HashSet, VecDeque};

    fn folder(name: &str) -> PathBuf {
        PathBuf::from(name)
    }

    fn running() -> Lifecycle {
        let mut app = Lifecycle::new();
        app.handle(Event::FolderChosen(folder("a")));
        assert_eq!(
            app.handle(Event::ServerReady(Generation(1))),
            [Effect::OpenEditor]
        );
        app
    }

    #[test]
    fn switches_only_after_the_old_server_exits() {
        let mut app = running();
        assert_eq!(
            app.handle(Event::FolderChosen(folder("b"))),
            [Effect::AskPage(CheckId(1))]
        );
        assert_eq!(
            app.handle(Event::PageAnswered(CheckId(1), PageAnswer::Saved)),
            [Effect::ShowSplash, Effect::StopServer(Generation(1))]
        );
        assert_eq!(
            app.handle(Event::ServerExited(Generation(1))),
            [Effect::StartServer(Generation(2), folder("b"))]
        );
        assert_eq!(app.handle(Event::ServerReady(Generation(1))), []);
        assert_eq!(
            app.handle(Event::ServerReady(Generation(2))),
            [Effect::OpenEditor]
        );
    }

    #[test]
    fn keeps_unsaved_edits_when_cancelled() {
        let mut app = running();
        app.handle(Event::QuitRequested);
        assert_eq!(
            app.handle(Event::PageAnswered(CheckId(1), PageAnswer::Unsaved)),
            [Effect::ConfirmDiscard]
        );
        assert_eq!(app.handle(Event::DiscardCancelled), [Effect::ResumePage]);
        // 取り消した確認への返事が遅れて届いても、終了しません。
        assert_eq!(
            app.handle(Event::PageAnswered(CheckId(1), PageAnswer::Saved)),
            []
        );
        assert_eq!(
            app.handle(Event::QuitRequested),
            [Effect::AskPage(CheckId(2))]
        );
    }

    #[test]
    fn restarts_a_crashed_server_without_reloading_the_editor() {
        let mut app = running();
        assert_eq!(
            app.handle(Event::ServerExited(Generation(1))),
            [Effect::OfferRestart]
        );
        assert_eq!(
            app.handle(Event::RestartAccepted),
            [Effect::StartServer(Generation(2), folder("a"))]
        );
        assert_eq!(app.handle(Event::ServerReady(Generation(2))), []);
    }

    #[test]
    fn a_server_that_cannot_start_offers_retry_or_quit() {
        let mut app = Lifecycle::new();
        app.handle(Event::FolderChosen(folder("a")));
        assert_eq!(
            app.handle(Event::ServerExited(Generation(1))),
            [Effect::OfferRetry]
        );
        assert_eq!(app.handle(Event::RestartDeclined), [Effect::Exit]);
    }

    #[test]
    fn quits_when_the_first_folder_is_not_chosen() {
        assert_eq!(
            Lifecycle::new().handle(Event::FolderCancelled),
            [Effect::Exit]
        );
    }

    /// 画面とサーバーを真似て、届きうる順番をすべて調べます。性質はモデルと同じです。
    #[derive(Clone, PartialEq, Eq, Hash, Debug)]
    #[expect(
        clippy::struct_excessive_bools,
        reason = "それぞれが独立した、画面の状態です"
    )]
    struct World {
        app: String,
        live: Vec<u32>,
        stopping: bool,
        ready: Vec<u32>,
        exited: Vec<u32>,
        page: Option<PathBuf>,
        served: PathBuf,
        dirty: bool,
        frozen: bool,
        asked: Option<u32>,
        replies: Vec<(u32, bool)>,
        confirming: bool,
        offering: bool,
        quit: bool,
    }

    #[test]
    #[expect(
        clippy::too_many_lines,
        reason = "1 手ずつの遷移を、1 か所で見比べられるようにします"
    )]
    fn every_order_of_events_keeps_the_model_properties() {
        const MAX_GENERATION: u32 = 3;
        const MAX_CHECK: u32 = 3;
        let start = World {
            app: String::new(),
            live: vec![],
            stopping: false,
            ready: vec![],
            exited: vec![],
            page: None,
            served: PathBuf::new(),
            dirty: false,
            frozen: false,
            asked: None,
            replies: vec![],
            confirming: false,
            offering: false,
            quit: false,
        };
        let mut seen = HashSet::new();
        let mut queue = VecDeque::from([(Vec::<Event>::new(), start)]);
        // 同じ状態を 2 度調べないように、状態機械の中身も鍵に含めます。
        while let Some((history, world)) = queue.pop_front() {
            let replay = || {
                let mut app = Lifecycle::new();
                for event in &history {
                    app.handle(event.clone());
                }
                app
            };
            let mut next = Vec::new();
            let mut world_only = |change: &dyn Fn(&mut World)| {
                let mut world = world.clone();
                change(&mut world);
                next.push((None, world));
            };
            if world.page.is_some() && !world.frozen && !world.dirty {
                world_only(&|w| w.dirty = true);
            }
            if let Some(id) = world.asked {
                world_only(&|w| {
                    w.asked = None;
                    w.frozen = !w.dirty;
                    w.replies.push((id, w.dirty));
                });
            }
            for &generation in &world.live {
                world_only(&|w| {
                    w.live.retain(|g| *g != generation);
                    w.exited.push(generation);
                });
                if !world.ready.contains(&generation) && !world.stopping && world.page.is_none() {
                    world_only(&|w| w.ready.push(generation));
                }
            }
            let mut send = |event: Event, change: &dyn Fn(&mut World)| {
                let mut world = world.clone();
                change(&mut world);
                next.push((Some(event), world));
            };
            for name in ["a", "b"] {
                send(Event::FolderChosen(folder(name)), &|_| {});
            }
            send(Event::QuitRequested, &|_| {});
            for &g in &world.ready {
                send(Event::ServerReady(Generation(g)), &|w| {
                    w.ready.retain(|x| *x != g);
                });
            }
            for &g in &world.exited {
                send(Event::ServerExited(Generation(g)), &|w| {
                    w.exited.retain(|x| *x != g);
                });
            }
            for &(id, dirty) in &world.replies {
                let answer = if dirty {
                    PageAnswer::Unsaved
                } else {
                    PageAnswer::Saved
                };
                send(Event::PageAnswered(CheckId(id), answer), &|w| {
                    w.replies.retain(|reply| reply.0 != id);
                });
            }
            // 時間切れです。画面の返事は、この後に届くこともあります。
            for id in 1..=MAX_CHECK {
                send(
                    Event::PageAnswered(CheckId(id), PageAnswer::Unsaved),
                    &|_| {},
                );
            }
            if world.confirming {
                // 破棄に同意した編集は、失っても構いません。
                send(Event::DiscardConfirmed, &|w| {
                    w.confirming = false;
                    w.dirty = false;
                    w.frozen = true;
                });
                send(Event::DiscardCancelled, &|w| w.confirming = false);
            }
            if world.offering {
                send(Event::RestartAccepted, &|w| w.offering = false);
                send(Event::RestartDeclined, &|w| w.offering = false);
            }

            for (event, mut world) in next {
                let mut history = history.clone();
                let mut app = replay();
                let effects = event.map_or_else(Vec::new, |event| {
                    history.push(event.clone());
                    app.handle(event)
                });
                for effect in effects {
                    match effect {
                        Effect::StartServer(generation, folder) => {
                            world.live.push(generation.0);
                            world.served = folder;
                            world.stopping = false;
                        }
                        Effect::StopServer(_) => world.stopping = true,
                        Effect::OpenEditor => world.page = Some(world.served.clone()),
                        Effect::ShowSplash => {
                            assert!(!world.dirty, "確認なしに編集を失いました: {history:?}");
                            world.page = None;
                            world.frozen = false;
                            world.asked = None;
                        }
                        Effect::AskPage(id) => world.asked = Some(id.0),
                        Effect::ResumePage => {
                            world.frozen = false;
                            world.asked = None;
                        }
                        Effect::ConfirmDiscard => world.confirming = true,
                        Effect::OfferRestart | Effect::OfferRetry => world.offering = true,
                        Effect::Exit => world.quit = true,
                    }
                }
                assert!(
                    world.live.len() <= 1,
                    "サーバーが 2 つ動いています: {history:?}"
                );
                assert!(
                    !world.quit || world.live.is_empty(),
                    "サーバーが残りました: {history:?}"
                );
                if let Some(page) = &world.page {
                    assert_eq!(page, &world.served, "前のフォルダーの画面です: {history:?}");
                }
                if app.generation.0 > MAX_GENERATION || app.last_check.0 > MAX_CHECK || world.quit {
                    continue;
                }
                world.app = format!("{app:?}");
                if seen.insert(world.clone()) {
                    queue.push_back((history, world));
                }
            }
        }
        assert!(
            seen.len() > 1000,
            "調べた状態が少なすぎます: {}",
            seen.len()
        );
    }
}
