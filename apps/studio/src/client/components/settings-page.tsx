import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PreviewLayout } from "@/components/live-zenn-preview";
import { RepositorySettings } from "@/components/repository-settings";
import { buttonVariants, Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { followLink } from "@/lib/route";
import {
  autofixOnSave,
  parseTerms,
  setAutofixOnSave,
  setWrapTerms,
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

function WritingSettings() {
  const [terms, setTerms] = useState(() => wrapTerms().join("\n"));
  const [autofix, setAutofix] = useState(autofixOnSave);
  return (
    <Section id="settings-writing" title="執筆">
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
            setWrapTerms(parseTerms(event.target.value));
          }}
        />
        <p className="text-sm text-muted-foreground">
          1 行に 1 語を書きます。保存するとき、本文にあるこれらの語を `Agentic Coding`
          のようにインラインコードで囲みます。コードブロックやすでに囲んだ語は変えません。この設定はこのブラウザにだけ保存します。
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
              setAutofixOnSave(event.target.checked);
            }}
          />
          保存時に Lint の指摘を自動で修正する
        </Label>
        <p className="text-sm text-muted-foreground">
          保存前チェックで見つかる指摘のうち、自動で直せるもの（表記ゆれ・箇条書きの記号・空白など）を保存の前に直します。直した内容は保存前チェックの画面に件数で表示します。
        </p>
      </div>
    </Section>
  );
}

export function SettingsPage({
  user,
  previewLayout,
  onPreviewLayoutChange,
  onRepositorySelected,
  onBack,
}: {
  user: SettingsUser | null;
  previewLayout: PreviewLayout;
  onPreviewLayoutChange: (layout: PreviewLayout) => void;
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
      <Section id="settings-display" title="表示">
        <div className="grid gap-2">
          <Label htmlFor="preview-layout">PCでのプレビュー</Label>
          <select
            id="preview-layout"
            className="native-select w-full"
            value={previewLayout}
            onChange={(event) =>
              onPreviewLayoutChange(event.currentTarget.value === "side" ? "side" : "modal")
            }
          >
            <option value="modal">モーダルで表示</option>
            <option value="side">執筆欄の右横に常時表示</option>
          </select>
          <p className="text-sm text-muted-foreground">
            画面の幅が1024px以上のときの表示方法です。これより狭い画面ではモーダルで表示します。
          </p>
        </div>
      </Section>
      <WritingSettings />
      {user?.repo && (
        <Section id="settings-repository" title="リポジトリ">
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
