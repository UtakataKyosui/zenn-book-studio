-------------------------- MODULE DesktopLifecycle --------------------------
(* デスクトップアプリの起動、フォルダーの切り替え、終了、異常終了。        *)
(*                                                                         *)
(* 対象: apps/desktop/src-tauri/src/lifecycle.rs                           *)
(* 仕様: openspec の desktop-app                                           *)
(*                                                                         *)
(* 前提                                                                    *)
(*  - サーバーの準備完了と終了は、世代の番号が付いた知らせで届く。         *)
(*    届く順番は決まっておらず、遅れて届くこともある。                     *)
(*  - 画面は、未保存かを聞かれ、保存済みと答えると同時に入力を止める。     *)
(*  - 返事がない画面は、時間切れで未保存として扱う。                       *)
(* 扱わないもの                                                            *)
(*  - アプリ自体の強制終了（標準入力が閉じることでサーバーが終わる）       *)
(*  - 応答しないサーバーを強制終了するまでの時間                           *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Folders,      \* 開けるフォルダー
  MaxGen,       \* 調べるサーバーの起動回数
  AskUnsaved,   \* 未保存の確認をする（変異では FALSE）
  FreezeInput,  \* 保存済みと答えた画面の入力を止める
  WaitForExit,  \* 古いサーバーの終了を待ってから次を起動する
  CheckGen      \* 古い世代の知らせを無視する

NoFolder == "none"

VARIABLES
  phase,    \* choosing / starting / running / stopping / crashed / quit
  gen,      \* 最後に起動したサーバーの世代
  folder,   \* 開いている（開こうとしている）フォルダー
  live,     \* 動いているサーバーの世代
  ready,    \* まだ処理していない、準備完了の知らせ
  exited,   \* まだ処理していない、終了の知らせ
  served,   \* 世代ごとの、サーバーが開いたフォルダー
  page,     \* 表示中の編集画面のフォルダー。なければ NoFolder
  dirty,    \* 画面に未保存の編集がある
  frozen,   \* 画面が入力を止めている
  ask,      \* no / page（画面に聞いている）/ user（利用者に聞いている）
  next,     \* 確認や終了の後にすること。フォルダーか "quit"
  lost      \* 確認なしに編集を失ったことがある

vars == <<phase, gen, folder, live, ready, exited, served, page, dirty, frozen, ask, next, lost>>

Init ==
  /\ phase = "choosing" /\ gen = 0 /\ folder = NoFolder
  /\ live = {} /\ ready = {} /\ exited = {} /\ served = [g \in 1..MaxGen |-> NoFolder]
  /\ page = NoFolder /\ dirty = FALSE /\ frozen = FALSE
  /\ ask = "no" /\ next = NoFolder /\ lost = FALSE

(* 新しい世代のサーバーを、フォルダー f で起動する。 *)
StartServer(f) ==
  /\ gen < MaxGen
  /\ gen' = gen + 1
  /\ live' = live \cup {gen + 1}
  /\ served' = [served EXCEPT ![gen + 1] = f]
  /\ folder' = f
  /\ phase' = "starting"

(* 編集画面を片付けて、起動中の画面に替える。 *)
LeavePage(agreed) ==
  /\ page' = NoFolder /\ dirty' = FALSE /\ frozen' = FALSE
  /\ lost' = (lost \/ (dirty /\ ~agreed))

(* 確認が済んだ後。サーバーが動いていれば終わらせ、いなければ次に進む。 *)
Leave(target, agreed) ==
  /\ LeavePage(agreed)
  /\ ask' = "no"
  /\ IF phase \in {"starting", "running"} /\ WaitForExit
       THEN phase' = "stopping" /\ next' = target /\ UNCHANGED <<gen, folder, live, served>>
       ELSE /\ next' = NoFolder
            /\ IF target = "quit"
                 THEN phase' = "quit" /\ UNCHANGED <<gen, folder, live, served>>
                 ELSE StartServer(target)

(* ---- 利用者の操作 ---- *)

ChooseFirst(f) ==
  /\ phase = "choosing" /\ StartServer(f)
  /\ UNCHANGED <<ready, exited, page, dirty, frozen, ask, next, lost>>

(* ウィンドウを閉じる、アプリを終了する、フォルダーを切り替える。 *)
Request(target) ==
  /\ ask = "no"
  /\ phase \in {"choosing", "starting", "running", "crashed"}
  /\ target # "quit" => phase \in {"running", "crashed"}
  /\ UNCHANGED <<ready, exited>>
  /\ IF page # NoFolder /\ AskUnsaved
       THEN /\ ask' = "page" /\ next' = target
            /\ UNCHANGED <<phase, gen, folder, live, served, page, dirty, frozen, lost>>
       ELSE Leave(target, FALSE)

(* 終了の処理中に、もう一度閉じる。 *)
QuitWhileStopping ==
  /\ phase = "stopping" /\ next' = "quit"
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, dirty, frozen, ask, lost>>

Edit ==
  /\ page # NoFolder /\ ~frozen /\ ~dirty /\ dirty' = TRUE
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, frozen, ask, next, lost>>

Save ==
  /\ dirty /\ phase = "running" /\ gen \in live /\ dirty' = FALSE
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, frozen, ask, next, lost>>

(* ---- 未保存の確認 ---- *)

(* 画面が保存済みと答え、入力を止める。返事がアプリに届くのは後になる。 *)
PageFreezes ==
  /\ ask = "page" /\ ~dirty /\ ask' = "clean" /\ frozen' = FreezeInput
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, dirty, next, lost>>

CleanArrives ==
  /\ ask = "clean" /\ Leave(next, FALSE) /\ UNCHANGED <<ready, exited>>

(* 未保存という返事か、時間切れ。時間切れでは、画面が先に止まっていることもある。 *)
AskUser ==
  /\ ask \in {"page", "clean"} /\ ask' = "user"
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, dirty, frozen, next, lost>>

Discard ==
  /\ ask = "user" /\ Leave(next, TRUE) /\ UNCHANGED <<ready, exited>>

(* 取り消すと、入力を再開する。 *)
Keep ==
  /\ ask = "user" /\ ask' = "no" /\ next' = NoFolder /\ frozen' = FALSE
  /\ UNCHANGED <<phase, gen, folder, live, ready, exited, served, page, dirty, lost>>

(* ---- サーバー ---- *)

ServerReady(g) ==
  /\ g \in live /\ ready' = ready \cup {g}
  /\ g = gen /\ phase = "starting" /\ g \notin ready
  /\ UNCHANGED <<phase, gen, folder, live, exited, served, page, dirty, frozen, ask, next, lost>>

(* 終わらせたとき、異常終了したとき、起動に失敗したとき。 *)
ServerExits(g) ==
  /\ g \in live /\ live' = live \ {g} /\ exited' = exited \cup {g}
  /\ UNCHANGED <<phase, gen, folder, ready, served, page, dirty, frozen, ask, next, lost>>

(* ---- 知らせの処理 ---- *)

HandleReady(g) ==
  /\ g \in ready /\ ready' = ready \ {g}
  /\ UNCHANGED <<gen, folder, live, exited, served, dirty, frozen, ask, next, lost>>
  /\ IF phase = "starting" /\ (CheckGen => g = gen)
       THEN /\ phase' = "running"
            \* 途中で止まったサーバーの再起動では、編集中の画面を残す。
            /\ page' = IF page = NoFolder THEN served[g] ELSE page
       ELSE UNCHANGED <<phase, page>>

HandleExited(g) ==
  /\ g \in exited /\ exited' = exited \ {g}
  /\ UNCHANGED <<ready, page, dirty, frozen, ask, lost>>
  /\ IF CheckGen => g = gen
       THEN CASE phase = "stopping" /\ next = "quit" ->
                   phase' = "quit" /\ next' = NoFolder /\ UNCHANGED <<gen, folder, live, served>>
              [] phase = "stopping" /\ next # "quit" ->
                   StartServer(next) /\ next' = NoFolder
              [] phase \in {"starting", "running"} ->
                   phase' = "crashed" /\ UNCHANGED <<gen, folder, live, served, next>>
              [] OTHER -> UNCHANGED <<phase, gen, folder, live, served, next>>
       ELSE UNCHANGED <<phase, gen, folder, live, served, next>>

Restart ==
  /\ phase = "crashed" /\ ask = "no" /\ StartServer(folder)
  /\ UNCHANGED <<ready, exited, page, dirty, frozen, ask, next, lost>>

Next ==
  \/ \E f \in Folders : ChooseFirst(f)
  \/ \E t \in Folders \cup {"quit"} : Request(t)
  \/ QuitWhileStopping \/ Edit \/ Save
  \/ PageFreezes \/ CleanArrives \/ AskUser \/ Discard \/ Keep
  \/ \E g \in 1..MaxGen : ServerReady(g) \/ ServerExits(g) \/ HandleReady(g) \/ HandleExited(g)
  \/ Restart

Spec ==
  /\ Init /\ [][Next]_vars
  /\ \A g \in 1..MaxGen : WF_vars(ServerExits(g) /\ phase = "stopping") /\ WF_vars(HandleExited(g))

(* ---- 性質 ---- *)

(* Requirement: 終了後にプロセスを残さない *)
OneServer == Cardinality(live) <= 1
NoServerAfterQuit == phase = "quit" => live = {}

(* Requirement: 未保存の編集を守る *)
NoSilentLoss == ~lost

(* Requirement: 原稿のフォルダーを選ぶ（前のフォルダーの画面を残さない） *)
PageShowsFolder == page # NoFolder => page = folder

(* 取り消した後や再起動の後に、入力できないままにならない *)
InputReturns == (frozen /\ ask = "no") => page = NoFolder

(* 終了や切り替えを始めたら、途中で止まらない（調べる起動回数の上限までの範囲） *)
StoppingEnds == (phase = "stopping" /\ gen < MaxGen) ~> phase \in {"starting", "running", "crashed", "quit"}
=============================================================================
