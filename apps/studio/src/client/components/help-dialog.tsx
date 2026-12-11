import { Bug, ExternalLink, GitBranch } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { newIssueUrl, repositoryUrl, supportUrl } from "../../shared/support";

const flow = [
  {
    title: "書く",
    body: "WYSIWYG と Markdown を切り替えて編集します。「画像を挿入」で画像を追加できます。",
  },
  {
    title: "AI 執筆補助・原稿チェックで整える",
    body: "「AI 執筆補助」で校正・推敲・続きの執筆を依頼し、「原稿チェック」で表記のゆれや文法を確認します。",
  },
  {
    title: "保存する",
    body: "「保存」（Ctrl+S / ⌘S）で原稿に書き込みます。Ctrl+Shift+S（⌘+Shift+S）なら、Lint の自動修正、表記ゆれの統一、語の囲みをしてから保存します。保存するまで、画面の変更は原稿に残りません。",
  },
  {
    title: "確認する",
    body: "「Zennで確認」で Zenn の表示を、本では「技術書典向けPDF」で紙面を確認できます。",
  },
];

const applying = [
  "AI の提案は、生成しただけでは本文に入りません。内容を確認し、必要なら提案欄で編集してから反映します。",
  "推敲の提案は、本文との差分が変更ごとに表示されます。変更ごとに「取り込む」「取り込まない」を選び、「提案で本文を置き換える」（一部だけ取り込むときは「選んだ N 件の変更だけを本文に反映」）で反映します。続きの執筆は「本文の末尾に追加」で反映します。",
  "校正の指摘は「この修正案を本文に反映」で1件ずつ反映します。引用箇所が本文に複数ある指摘や「要確認」の指摘には、このボタンは出ません。修正案を見て手で直してください。",
  "反映した内容は未保存です。画面上部の「元に戻す」で反映前に戻せます。反映後に自分で書き足すと、元に戻せなくなります。",
  "ダイアログを開いたあとに本文を編集すると、反映できません。ダイアログを開き直してください。",
];

const shortcuts = [
  { keys: "Ctrl+S / ⌘S", action: "保存（自動修正なし）" },
  { keys: "Ctrl+Shift+S / ⌘+Shift+S", action: "自動修正・表記ゆれの統一・語の囲みをして保存" },
];

/** 使い方の流れ、AI の提案を反映する手順、不具合の報告先をまとめたヘルプ。 */
export function HelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-10">
          <DialogTitle>ヘルプ</DialogTitle>
          <DialogDescription>
            Zenn Book Studio の使い方と、困ったときの連絡先です。
          </DialogDescription>
        </DialogHeader>

        <section className="grid gap-2" aria-labelledby="help-flow">
          <h3 id="help-flow" className="font-medium">
            基本の流れ
          </h3>
          <ol className="grid gap-2">
            {flow.map(({ title, body }, index) => (
              <li key={title} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {index + 1}
                </span>
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-2" aria-labelledby="help-apply">
          <h3 id="help-apply" className="font-medium">
            AI の提案を本文に反映する
          </h3>
          <ul className="grid list-disc gap-1.5 pl-5 text-muted-foreground">
            {applying.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Claude などの MCP クライアントから使う場合、Studio
            は提案を検証するだけで、原稿には書き込みません。ローカル版は承認後にクライアント側が書き込み、オンライン版は承認後に
            PR を作ります。
          </p>
        </section>

        <section className="grid gap-2" aria-labelledby="help-shortcuts">
          <h3 id="help-shortcuts" className="font-medium">
            ショートカット
          </h3>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            {shortcuts.map(({ keys, action }) => (
              <div key={keys} className="contents">
                <dt>
                  <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {keys}
                  </kbd>
                </dt>
                <dd className="text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="grid gap-2 border-t pt-4" aria-labelledby="help-report">
          <h3 id="help-report" className="font-medium">
            不具合の報告・要望
          </h3>
          <p className="text-muted-foreground">
            うまく動かないときや、ほしい機能があるときは、GitHub の Issue
            でお知らせください。何をしたら何が起きたか、画面に出たメッセージを書いてもらえると助かります。原稿の内容や
            API キーは書かないでください。
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={newIssueUrl}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "default" })}
            >
              <Bug />
              Issue を立てる
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
            <a
              href={supportUrl}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline" })}
            >
              既存の Issue を見る
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </div>
          <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <GitBranch className="size-4 shrink-0" aria-hidden="true" />
            <span className="shrink-0">リポジトリ:</span>
            <a
              href={repositoryUrl}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 truncate underline underline-offset-3 hover:text-foreground"
            >
              {repositoryUrl}
            </a>
          </p>
        </section>

        <div className="flex justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            閉じる
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
