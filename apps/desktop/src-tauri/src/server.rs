//! 同梱したサーバーのプロセスを起動し、終わらせます。

use std::ffi::OsString;
use std::io::{self, BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

/// 標準入力を閉じてから、強制終了するまでの時間です。
const STOP_GRACE: Duration = Duration::from_secs(3);
/// 起動できない理由として見せる、ログの行数です。
const LOG_LINES: usize = 8;

/// サーバーの起動に使うコマンドです。
#[derive(Debug, Clone)]
pub struct ServerCommand {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub env: Vec<(&'static str, OsString)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum News {
    Ready,
    /// 終わりました。最後のログを添えます。
    Exited(String),
}

/// 動いているサーバーです。[`Server::stop`] か破棄で、終了を始めます。
#[derive(Debug)]
pub struct Server {
    /// 閉じると、サーバーが自分で終わります。アプリが強制終了しても OS が閉じます。
    stdin: Option<ChildStdin>,
    stop: mpsc::Sender<()>,
}

impl Server {
    /// 起動し、準備完了と終了を `on_news` に伝えます。起動できないときも、終了として伝えます。
    pub fn start(command: &ServerCommand, on_news: impl Fn(News) + Send + Sync + 'static) -> Self {
        let (stop, stopped) = mpsc::channel();
        let on_news = Arc::new(on_news);
        let stdin = match spawn(command) {
            Ok((mut child, family)) => {
                let stdin = child.stdin.take();
                let log = Arc::new(Mutex::new(Vec::new()));
                if let Some(stdout) = child.stdout.take() {
                    let (log, on_news) = (Arc::clone(&log), Arc::clone(&on_news));
                    thread::spawn(move || {
                        // 別のプログラムが同じポートで応答しても間違えないよう、ポートではなく出力を見ます。
                        read_lines(stdout, &log, |line| {
                            if line.starts_with("CMS http://") {
                                on_news(News::Ready);
                            }
                        });
                    });
                }
                if let Some(stderr) = child.stderr.take() {
                    let log = Arc::clone(&log);
                    thread::spawn(move || read_lines(stderr, &log, |_| {}));
                }
                thread::spawn(move || {
                    wait(&mut child, &family, &stopped);
                    let log = log
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .join("\n");
                    on_news(News::Exited(log));
                });
                stdin
            }
            Err(error) => {
                let message = format!("{}: {error}", command.program.display());
                thread::spawn(move || on_news(News::Exited(message)));
                None
            }
        };
        Self { stdin, stop }
    }

    /// 終了を始めます。終わると、`on_news` に [`News::Exited`] が届きます。
    pub fn stop(&mut self) {
        self.stdin = None;
        // 受け手がいないのは、もう終わっているときだけです。
        let _ = self.stop.send(());
    }
}

/// 終わるのを待ちます。終了を頼んでも終わらなければ、子孫ごと強制終了します。
fn wait(child: &mut Child, family: &Family, stopped: &mpsc::Receiver<()>) {
    const POLL: Duration = Duration::from_millis(50);
    let mut grace = None;
    loop {
        if matches!(child.try_wait(), Ok(Some(_)) | Err(_)) {
            break;
        }
        match stopped.recv_timeout(POLL) {
            Ok(()) => grace = grace.or(Some(STOP_GRACE)),
            Err(RecvTimeoutError::Timeout) => {}
            // `Server` が破棄されました。終了を頼まれたときと同じに扱います。
            Err(RecvTimeoutError::Disconnected) => {
                grace = grace.or(Some(STOP_GRACE));
                thread::sleep(POLL);
            }
        }
        if let Some(left) = &mut grace {
            *left = left.saturating_sub(POLL);
            if left.is_zero() {
                break;
            }
        }
    }
    // サーバーだけが先に止まると、プレビューのプロセスが残ります。
    family.kill();
    let _ = child.kill();
    let _ = child.wait();
}

fn read_lines(source: impl Read, log: &Mutex<Vec<String>>, on_line: impl Fn(&str)) {
    for line in BufReader::new(source).split(b'\n') {
        let Ok(line) = line else { return };
        let line = String::from_utf8_lossy(&line).trim_end().to_owned();
        on_line(&line);
        let mut log = log.lock().unwrap_or_else(PoisonError::into_inner);
        if log.len() == LOG_LINES {
            log.remove(0);
        }
        log.push(line);
    }
}

fn spawn(command: &ServerCommand) -> io::Result<(Child, Family)> {
    let mut process = Command::new(&command.program);
    process
        .args(&command.args)
        .envs(command.env.iter().map(|(name, value)| (name, value)))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    Family::spawn(&mut process)
}

/// サーバーと、そこから起動したプロセスの集まりです。
#[cfg(unix)]
#[derive(Debug)]
struct Family(Option<rustix::process::Pid>);

#[cfg(unix)]
impl Family {
    fn spawn(process: &mut Command) -> io::Result<(Child, Self)> {
        use std::os::unix::process::CommandExt;
        let child = process.process_group(0).spawn()?;
        let group = rustix::process::Pid::from_child(&child);
        Ok((child, Self(Some(group))))
    }

    fn kill(&self) {
        if let Some(group) = self.0 {
            // もう誰もいなければ失敗しますが、それで構いません。
            let _ = rustix::process::kill_process_group(group, rustix::process::Signal::KILL);
        }
    }
}

#[cfg(windows)]
#[derive(Debug)]
struct Family(win32job::Job);

#[cfg(windows)]
impl Family {
    fn spawn(process: &mut Command) -> io::Result<(Child, Self)> {
        use std::os::windows::io::AsRawHandle;
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut limits = win32job::ExtendedLimitInfo::new();
        limits.limit_kill_on_job_close();
        let job = win32job::Job::create_with_limit_info(&limits).map_err(io::Error::other)?;
        let mut child = process.creation_flags(CREATE_NO_WINDOW).spawn()?;
        if let Err(error) = job.assign_process(child.as_raw_handle() as isize) {
            let _ = child.kill();
            return Err(io::Error::other(error));
        }
        Ok((child, Self(job)))
    }

    /// 何もしません。破棄で Job を閉じると、OS が中のプロセスを全部止めます。
    fn kill(&self) {}
}

/// 同梱物の置き場所です。`scripts/runtime.mjs` が作ります。
#[derive(Debug, Clone)]
pub struct Runtime(PathBuf);

impl Runtime {
    pub fn new(directory: impl Into<PathBuf>) -> Self {
        Self(directory.into())
    }

    /// `folder` を `port` で開くコマンドを作ります。
    pub fn command(&self, folder: &Path, port: u16) -> io::Result<ServerCommand> {
        let node = if cfg!(windows) { "node.exe" } else { "node" };
        let preview = std::net::TcpListener::bind(("127.0.0.1", 0))?
            .local_addr()?
            .port();
        Ok(ServerCommand {
            program: self.0.join(node),
            args: vec![self.0.join("app/dist/server/cli.mjs").into(), folder.into()],
            env: vec![
                ("STUDIO_DESKTOP", "1".into()),
                ("STUDIO_FONT_DIR", self.0.join("fonts").into()),
                ("PORT", port.to_string().into()),
                ("ZENN_PORT", preview.to_string().into()),
            ],
        })
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;
    use std::time::Instant;

    fn start(script: &str) -> (Server, Receiver<News>) {
        let (send, news) = mpsc::channel();
        let command = ServerCommand {
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into()],
            env: vec![],
        };
        let server = Server::start(&command, move |item| {
            let _ = send.send(item);
        });
        (server, news)
    }

    fn next(news: &Receiver<News>) -> News {
        news.recv_timeout(Duration::from_secs(10))
            .expect("知らせが届きません")
    }

    fn is_running(pid: &str) -> bool {
        Command::new("kill")
            .args(["-0", pid])
            .stderr(Stdio::null())
            .status()
            .unwrap()
            .success()
    }

    fn assert_stops(pid: &str) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while is_running(pid) {
            assert!(Instant::now() < deadline, "プロセス {pid} が残っています");
            thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn stops_by_closing_stdin() {
        let (mut server, news) = start("echo CMS http://127.0.0.1:1; cat >/dev/null");
        assert_eq!(next(&news), News::Ready);
        let begun = Instant::now();
        server.stop();
        assert!(matches!(next(&news), News::Exited(_)));
        assert!(begun.elapsed() < STOP_GRACE, "強制終了を待っていました");
    }

    #[test]
    fn kills_the_whole_family_when_it_does_not_stop() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("pid");
        let (mut server, news) = start(&format!(
            "sleep 60 & echo $! > '{}'; echo CMS http://x; trap '' TERM; while :; do sleep 1; done",
            file.display()
        ));
        assert_eq!(next(&news), News::Ready);
        server.stop();
        assert!(matches!(next(&news), News::Exited(_)));
        assert_stops(std::fs::read_to_string(file).unwrap().trim());
    }

    #[test]
    fn a_crash_leaves_no_children() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("pid");
        let (_server, news) = start(&format!(
            "sleep 60 & echo $! > '{}'; echo 理由 >&2; exit 1",
            file.display()
        ));
        assert!(matches!(next(&news), News::Exited(_)));
        assert_stops(std::fs::read_to_string(file).unwrap().trim());
    }

    #[test]
    fn dropping_the_server_stops_it() {
        let (server, news) = start("echo CMS http://x; cat >/dev/null");
        assert_eq!(next(&news), News::Ready);
        drop(server);
        assert!(matches!(next(&news), News::Exited(_)));
    }

    #[test]
    fn a_missing_program_is_reported_as_an_exit() {
        let (send, news) = mpsc::channel();
        let command = ServerCommand {
            program: "/no/such/node".into(),
            args: vec![],
            env: vec![],
        };
        let _server = Server::start(&command, move |item| {
            let _ = send.send(item);
        });
        let News::Exited(message) = next(&news) else {
            panic!("起動したことになっています")
        };
        assert!(message.contains("/no/such/node"), "{message}");
    }
}
