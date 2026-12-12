import { formatNotationRules, parseNotationRules, type NotationRule } from "@/lib/unify-notation";
import { ArrowLeft, Download, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PreviewLayout } from "@/components/live-zenn-preview";
import { RepositorySettings } from "@/components/repository-settings";
import { buttonVariants, Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { clearOfflineCache } from "@/lib/offline-cache";
import { promptInstall, useInstallState } from "@/lib/pwa-install";
import { followLink } from "@/lib/route";
import { pushSettings } from "@/lib/settings-sync";
import {
  aiCheckOnSave,
  autofixOnSave,
  setAiCheckOnSave,
  saveCheckOnSave,
  setSaveCheckOnSave,
  parseTerms,
  setAutofixOnSave,
  setNotationRules,
  setWrapTerms,
  notationRules,
  wrapTerms,
} from "@/lib/writing-settings";

type SettingsUser = {
  login: string | null;
  repo: string | null;
  branch: string | null;
  local?: boolean;
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 border-t pt-6">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

type NotationRow = { id: number; from: string; to: string };

let notationRowId = 0;
const newRow = (from = "", to = ""): NotationRow => ({ id: ++notationRowId, from, to });
const rowsFromRules = (rules: NotationRule[]) =>
  rules.length ? rules.map(({ from, to }) => newRow(from, to)) : [newRow()];
/** The rules the rows stand for; empty or invalid rows are dropped as `parseNotationRules` does. */
const rulesFromRows = (rows: NotationRow[]) =>
  parseNotationRules(rows.map(({ from, to }) => `${from.trim()} → ${to.trim()}`).join("\n"));

/** One pair of inputs per rule, with buttons to add and remove pairs. */
function NotationRulesEditor({
  rows,
  onChange,
}: {
  rows: NotationRow[];
  onChange: (rows: NotationRow[]) => void;
}) {
  const update = (id: number, patch: Partial<NotationRow>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const inputClass =
    "h-9 w-0 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-sm";
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] gap-2"
      role="group"
      aria-labelledby="notation-rules-label"
    >
      {rows.map((row, index) => (
        <div key={row.id} className="flex min-w-0 items-center gap-2">
          <input
            className={inputClass}
            spellCheck={false}
            placeholder={index === 0 ? "サーバ" : "揺れた表記"}
            aria-label={`${index + 1} 件目の揺れた表記`}
            value={row.from}
            onChange={(event) => update(row.id, { from: event.target.value })}
          />
          <span aria-hidden="true" className="text-muted-foreground">
            →
          </span>
          <input
            className={inputClass}
            spellCheck={false}
            placeholder={index === 0 ? "サーバー" : "使う表記"}
            aria-label={`${index + 1} 件目の使う表記`}
            value={row.to}
            onChange={(event) => update(row.id, { to: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={`${index + 1} 件目を削除`}
            onClick={() => {
              const rest = rows.filter(({ id }) => id !== row.id);
              onChange(rest.length ? rest : [newRow()]);
            }}
          >
            <X />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => onChange([...rows, newRow()])}
      >
        <Plus />
        追加
      </Button>
    </div>
  );
}

function SaveRow({ dirty, saved }: { dirty: boolean; saved: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Button type="submit" disabled={!dirty}>
        保存
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {saved && !dirty ? "保存しました" : ""}
      </p>
    </div>
  );
}

/** How the writing settings are kept on the server; see `OnlineStudio`. */
export type SettingsSync = {
  /** `local`: this app keeps them in the browser only. `failed`: the first read from the server failed. */
  status: "local" | "loading" | "synced" | "failed";
  /** Changes when the server's settings were read into the browser, so the form starts over from them. */
  revision: number;
  reload: () => Promise<void>;
  markSynced: () => void;
};

/** The line that says where a setting is kept. */
function storedIn(sync: SettingsSync) {
  return sync.status === "synced"
    ? "この設定はアカウントに保存し、ほかのブラウザでも使います。"
    : "この設定はこのブラウザにだけ保存します。";
}

/**
 * Sends the browser's settings to the server after a save. Returns the message to show when that
 * fails, or an empty string. The browser already has the new values, so a failure leaves them working.
 */
async function saveToServer(sync: SettingsSync) {
  if (sync.status === "local" || sync.status === "loading") return "";
  try {
    await pushSettings();
    // After a failed first read, a save that goes through brings the sync back.
    if (sync.status === "failed") sync.markSynced();
    return "";
  } catch (error) {
    return (
      (error instanceof Error ? error.message : "") +
      " このブラウザには保存しました。サーバーへの保存はもう一度「保存」を押してください。"
    );
  }
}

/** Says why the form is locked, or that the first read from the server failed. */
function SyncNotice({ sync }: { sync: SettingsSync }) {
  if (sync.status === "loading")
    return (
      <p role="status" className="text-sm text-muted-foreground">
        アカウントに保存した設定を読み込んでいます…
      </p>
    );
  if (sync.status !== "failed") return null;
  return (
    <div role="alert" className="grid gap-2 rounded-lg border border-destructive/50 p-3 text-sm">
      <p>
        アカウントに保存した設定を読み込めませんでした。いまはこのブラウザの設定を表示しています。「保存」を押すと、この内容をアカウントに保存します。
      </p>
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => void sync.reload()}
      >
        もう一度読み込む
      </Button>
    </div>
  );
}

function DisplaySettings({
  previewLayout,
  onPreviewLayoutChange,
  sync,
}: {
  previewLayout: PreviewLayout;
  onPreviewLayoutChange: (layout: PreviewLayout) => void;
  sync: SettingsSync;
}) {
  const [layout, setLayout] = useState(previewLayout);
  const [saved, setSaved] = useState(false);
  const [syncError, setSyncError] = useState("");
  return (
    <Section id="settings-display" title="表示設定">
      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          onPreviewLayoutChange(layout);
          setSaved(true);
          const error = await saveToServer(sync);
          setSyncError(error);
          if (error) setSaved(false);
        }}
      >
        <fieldset disabled={sync.status === "loading"} className="grid min-w-0 gap-4">
          <div className="grid gap-2">
            <Label htmlFor="preview-layout">PCでのプレビュー</Label>
            <select
              id="preview-layout"
              className="native-select w-full"
              value={layout}
              onChange={(event) => {
                setLayout(event.currentTarget.value === "side" ? "side" : "modal");
                setSaved(false);
              }}
            >
              <option value="modal">モーダルで表示</option>
              <option value="side">執筆欄の右横に常時表示</option>
            </select>
            <p className="text-sm text-muted-foreground">
              画面の幅が1024px以上のときの表示方法です。これより狭い画面ではモーダルで表示します。
              {storedIn(sync)}
            </p>
          </div>
          {syncError && (
            <p role="alert" className="text-sm text-destructive">
              {syncError}
            </p>
          )}
          <SaveRow dirty={layout !== previewLayout || syncError !== ""} saved={saved} />
        </fieldset>
      </form>
    </Section>
  );
}

function WritingSettings({ sync }: { sync: SettingsSync }) {
  const [savedTerms, setSavedTerms] = useState(() => wrapTerms().join("\n"));
  const [savedNotation, setSavedNotation] = useState(() => formatNotationRules(notationRules()));
  const [savedAutofix, setSavedAutofix] = useState(autofixOnSave);
  const [savedCheck, setSavedCheck] = useState(saveCheckOnSave);
  const [savedAi, setSavedAi] = useState(aiCheckOnSave);
  const [terms, setTerms] = useState(savedTerms);
  const [notationRows, setNotationRows] = useState(() => rowsFromRules(notationRules()));
  const notation = formatNotationRules(rulesFromRows(notationRows));
  const [autofix, setAutofix] = useState(savedAutofix);
  const [check, setCheck] = useState(savedCheck);
  const [ai, setAi] = useState(savedAi);
  const [saved, setSaved] = useState(false);
  const [syncError, setSyncError] = useState("");
  const dirty =
    terms !== savedTerms ||
    notation !== savedNotation ||
    autofix !== savedAutofix ||
    check !== savedCheck ||
    ai !== savedAi;
  return (
    <Section id="settings-writing" title="執筆時設定">
      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const normalized = parseTerms(terms);
          setWrapTerms(normalized);
          const rules = rulesFromRows(notationRows);
          setNotationRules(rules);
          setAutofixOnSave(autofix);
          setSaveCheckOnSave(check);
          setAiCheckOnSave(ai);
          const text = normalized.join("\n");
          setTerms(text);
          setSavedTerms(text);
          const notationText = formatNotationRules(rules);
          setNotationRows(rowsFromRules(rules));
          setSavedNotation(notationText);
          setSavedAutofix(autofix);
          setSavedCheck(check);
          setSavedAi(ai);
          setSaved(true);
          const error = await saveToServer(sync);
          setSyncError(error);
          if (error) setSaved(false);
        }}
      >
        {/* The server's settings replace the browser's when they arrive; edits made before then would be lost. */}
        <fieldset disabled={sync.status === "loading"} className="grid min-w-0 gap-4">
          <div className="grid gap-2">
            <Label htmlFor="wrap-terms">保存時にバッククォートで囲む語</Label>
            <textarea
              id="wrap-terms"
              className="min-h-28 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 font-mono text-sm"
              spellCheck={false}
              placeholder={"Agentic Coding\nMCP"}
              value={terms}
              onChange={(event) => {
                setTerms(event.target.value);
                setSaved(false);
              }}
            />
            <p className="text-sm text-muted-foreground">
              1 行に 1 語を書きます。保存するとき、本文にあるこれらの語を `Agentic Coding`
              のようにインラインコードで囲みます。コードブロックやすでに囲んだ語は変えません。
              {storedIn(sync)}
            </p>
          </div>
          <div className="grid gap-2">
            <Label id="notation-rules-label">保存時に統一する表記ゆれ</Label>
            <NotationRulesEditor
              rows={notationRows}
              onChange={(rows) => {
                setNotationRows(rows);
                setSaved(false);
              }}
            />
            <p className="text-sm text-muted-foreground">
              左に揺れた表記、右に使う表記を入れ、「追加」で組を増やし、×で減らします。保存するとき、本文にある揺れた表記を使う表記に直します。コードブロックとインラインコードの中は変えません。使う表記を含む語（「サーバ
              → サーバー」のときの「サーバー」）はそのままです。{storedIn(sync)}
            </p>
          </div>
          <div className="grid gap-2">
            <Label className="flex items-center gap-2 font-normal">
              <input
                id="autofix-on-save"
                type="checkbox"
                checked={autofix}
                onChange={(event) => {
                  setAutofix(event.target.checked);
                  setSaved(false);
                }}
              />
              「保存」ボタンでも Lint の指摘を自動で修正する
            </Label>
            <p className="text-sm text-muted-foreground">
              保存前チェックで見つかる指摘のうち、自動で直せるもの（表記ゆれ・箇条書きの記号・空白など）を保存の前に直します。直した内容は保存前チェックの画面に件数で表示します。
              キーボードでは、Ctrl+S（⌘S）は自動修正も語の囲みもせずに保存し、Ctrl+Shift+S（⌘+Shift+S）は自動修正と語の囲みを行ってから保存します。
            </p>
          </div>
          <div className="grid gap-2">
            <Label className="flex items-center gap-2 font-normal">
              <input
                id="save-check-on-save"
                type="checkbox"
                checked={check}
                onChange={(event) => {
                  setCheck(event.target.checked);
                  setSaved(false);
                }}
              />
              保存前の Lint チェックを表示する
            </Label>
            <p className="text-sm text-muted-foreground">
              オフにすると、保存のたびに Lint
              の結果を確認する画面を開かず、そのまま保存します。保存前チェックの「次から Lint
              のチェックを表示しない」でもオフになります。
            </p>
          </div>
          <div className="grid gap-2">
            <Label className="flex items-center gap-2 font-normal">
              <input
                id="ai-check-on-save"
                type="checkbox"
                checked={ai}
                onChange={(event) => {
                  setAi(event.target.checked);
                  setSaved(false);
                }}
              />
              保存のたびに AI 校正を開く
            </Label>
            <p className="text-sm text-muted-foreground">
              オンにすると、保存のたびに AI 校正を直接開きます。Lint
              のチェックを表示しない設定でも開きます。AI 校正を実行すると API 利用料が発生します。
            </p>
          </div>
          {syncError && (
            <p role="alert" className="text-sm text-destructive">
              {syncError}
            </p>
          )}
          <SaveRow dirty={dirty || syncError !== ""} saved={saved} />
        </fieldset>
      </form>
    </Section>
  );
}

/** Offers installing the studio as an app. Shown only where the browser can install it. */
function InstallSection() {
  const state = useInstallState();
  if (state === "unavailable") return null;
  return (
    <Section id="settings-install" title="アプリとして使う">
      <p className="text-sm text-muted-foreground">
        ホーム画面やアプリ一覧から、ブラウザのタブなしで開けます。一度開いたあとは、オフラインでも画面を開けます。
      </p>
      {state === "promptable" ? (
        <Button type="button" className="justify-self-start" onClick={() => void promptInstall()}>
          <Download />
          インストール
        </Button>
      ) : (
        <p className="text-sm">
          Safari の共有ボタンから「ホーム画面に追加」を選ぶとインストールできます。
        </p>
      )}
    </Section>
  );
}

export function SettingsPage({
  user,
  previewLayout,
  onPreviewLayoutChange,
  settingsSync,
  onRepositorySelected,
  onBack,
}: {
  user: SettingsUser | null;
  previewLayout: PreviewLayout;
  onPreviewLayoutChange: (layout: PreviewLayout) => void;
  settingsSync: SettingsSync;
  onRepositorySelected: () => Promise<void>;
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <main className="mx-auto grid w-full max-w-2xl gap-6 p-4 sm:p-8">
      <header className="grid gap-3">
        <a
          data-slot="button"
          href="/"
          className={buttonVariants({ variant: "ghost", className: "justify-self-start" })}
          onClick={(event) => followLink(event, onBack)}
        >
          <ArrowLeft />
          編集に戻る
        </a>
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none">
            ワークスペース設定
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            プレビューの表示方法や原稿の保存先を設定します。
          </p>
        </div>
      </header>
      <SyncNotice sync={settingsSync} />
      <DisplaySettings
        key={settingsSync.revision}
        previewLayout={previewLayout}
        onPreviewLayoutChange={onPreviewLayoutChange}
        sync={settingsSync}
      />
      <WritingSettings key={settingsSync.revision} sync={settingsSync} />
      <InstallSection />
      {user?.repo && (
        <Section id="settings-repository" title="リポジトリ設定">
          <div className="grid gap-2 text-sm">
            <p>{user.local ? "ローカル編集" : "原稿の保存先"}</p>
            <p className="break-all font-mono">
              {user.repo}
              {user.branch ? " / " + user.branch : ""}
            </p>
          </div>
          <RepositorySettings
            local={!!user.local}
            repo={user.repo}
            branch={user.branch}
            confirmSwitch
            onSelected={onRepositorySelected}
          />
        </Section>
      )}
      {user?.repo && !user.local && (
        <Section id="settings-account" title="アカウント">
          <p className="text-sm">GitHub: {user.login}</p>
          <form
            method="post"
            action="/auth/logout"
            onSubmit={(event) => {
              if (!window.confirm("未保存の変更がある場合は失われます。ログアウトしますか？"))
                event.preventDefault();
              // The welcome page after signing out runs no app code, so the cache goes now.
              else clearOfflineCache();
            }}
          >
            <Button type="submit" variant="ghost">
              ログアウト
            </Button>
          </form>
        </Section>
      )}
    </main>
  );
}
