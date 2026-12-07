import { useEffect, useRef, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpenCheck,
  Check,
  ChevronDown,
  Copy,
  FilePenLine,
  KeyRound,
  ListChecks,
  PenLine,
  Plug,
  SaveOff,
  ScanSearch,
  ShieldCheck,
  SpellCheck,
  Terminal,
} from "lucide-react";
import {
  mcpPrompts,
  mcpRegistration,
  mcpServerName,
  mcpToolGroups,
  mcpTools,
  type McpToolGroup,
} from "@utakatakyosui/zenn-book-mcp/catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";

/** Shown when the server does not say how it was started, such as the online version. */
const fallbackServer = {
  command: "npx",
  args: ["-y", "@utakatakyosui/zenn-book-mcp", "/path/to/manuscripts"],
};

type Icon = ComponentType<{ className?: string }>;

/** Each prompt keeps the colour of the Studio feature it stands in for. */
const promptStyles: Record<string, { icon: Icon; tone: string }> = {
  review_manuscript: {
    icon: SpellCheck,
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  rewrite_manuscript: {
    icon: PenLine,
    tone: "bg-blue-50 text-blue-700 ring-blue-200",
  },
  continue_manuscript: {
    icon: FilePenLine,
    tone: "bg-violet-50 text-violet-700 ring-violet-200",
  },
  pre_save_check: {
    icon: ListChecks,
    tone: "bg-amber-50 text-amber-700 ring-amber-200",
  },
  independent_review: {
    icon: ScanSearch,
    tone: "bg-sky-50 text-sky-700 ring-sky-200",
  },
};

const groupTones: Record<McpToolGroup, string> = {
  manuscript: "bg-sky-100 text-sky-800",
  assist: "bg-violet-100 text-violet-800",
  check: "bg-emerald-100 text-emerald-800",
  reference: "bg-amber-100 text-amber-800",
};

const promises: { icon: Icon; label: string }[] = [
  { icon: ShieldCheck, label: "Studio はモデルを呼ばない" },
  { icon: KeyRound, label: "API キー・API 利用料は不要" },
  { icon: SaveOff, label: "原稿は保存しない（承認後に Claude が書き込む）" },
];

const onlinePromises: { icon: Icon; label: string }[] = [
  promises[0],
  promises[1],
  { icon: SaveOff, label: "既定ブランチには書き込まない（承認後に PR を作る）" },
];

function CopyBlock({ label, language, text }: { label: string; language: string; text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);
  const show = (next: "copied" | "failed") => {
    setState(next);
    clearTimeout(reset.current);
    reset.current = setTimeout(() => setState("idle"), 2000);
  };
  return (
    <div className="min-w-0 overflow-hidden rounded-md bg-slate-900 ring-1 ring-slate-800">
      <div className="flex items-center justify-between gap-2 border-b border-slate-700/70 bg-slate-800/80 px-3 py-1">
        <span className="font-mono text-[11px] tracking-wide text-slate-400 uppercase">
          {language}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 text-slate-200 hover:bg-slate-700 hover:text-white focus-visible:ring-slate-400"
          aria-label={label + "をコピー"}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => show("copied"),
              () => show("failed"),
            )
          }
        >
          {state === "copied" ? <Check className="text-emerald-400" /> : <Copy />}
          {state === "copied" ? "コピーしました" : "コピー"}
        </Button>
      </div>
      <pre
        translate="no"
        className="overflow-x-auto p-3 text-xs leading-relaxed whitespace-pre text-slate-100"
      >
        {text}
      </pre>
      <p
        aria-live="polite"
        className={state === "failed" ? "px-3 pb-2 text-xs text-amber-300" : "sr-only"}
      >
        {state === "copied"
          ? label + "をコピーしました"
          : state === "failed"
            ? "コピーできませんでした。上の内容を選択してコピーしてください。"
            : ""}
      </p>
    </div>
  );
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
      <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
        {number}
      </span>
      <h3 className="self-center font-medium">{title}</h3>
      <div className="col-start-2 mt-2 grid min-w-0 gap-2">{children}</div>
    </section>
  );
}

/**
 * How to use writing assist with a Claude subscription: register Studio's MCP server with
 * Claude Code or Claude Desktop, whose own model then does the writing.
 */
export function McpGuide({ online }: { online: boolean }) {
  const session = useQuery({
    queryKey: ["session"],
    queryFn: api.session,
    retry: false,
    enabled: !online,
  });
  const server = session.data?.mcp;
  const registration = mcpRegistration(server ?? fallbackServer);
  const remoteUrl = window.location.origin + "/mcp";
  const remoteCommand = `claude mcp add --transport http ${mcpServerName} ${remoteUrl}`;
  const visiblePromises = online ? onlinePromises : promises;
  return (
    <Collapsible
      id="mcp-guide"
      className="min-w-0 overflow-hidden rounded-lg border border-primary/25 bg-card"
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
          <Plug className="size-5" />
        </span>
        <span className="grid flex-1 gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
            Claude のサブスクで使う（MCP 連携）
            <Badge className="bg-emerald-700 text-white">API キー不要</Badge>
            {online && <Badge className="bg-sky-100 text-sky-800">リモート MCP</Badge>}
          </span>
          <span className="text-xs text-muted-foreground">
            {online
              ? "ローカルに何も入れずに、Claude Code・Claude Desktop から自分のリポジトリの原稿で AI 執筆補助と保存前チェックを実行できます"
              : "Claude Code・Claude Desktop から、この AI 執筆補助と保存前チェックを実行できます"}
          </span>
        </span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-panel-open:rotate-180 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsibleContent className="grid min-w-0 gap-5 border-t border-primary/15 bg-background/80 px-3 py-4 text-sm">
        <div className="grid gap-2 rounded-md bg-accent/60 p-3">
          <p className="text-accent-foreground">
            Claude Pro / Max のサブスク用トークンは Studio
            に入力できません（第三者のアプリがモデルの呼び出しに使うことは規約で認められていません）。代わりに
            Studio の MCP サーバーを登録すると、推敲や校正は Claude 側のモデルが行います。
          </p>
          <ul className="flex flex-wrap gap-2">
            {visiblePromises.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs ring-1 ring-primary/15"
              >
                <Icon className="size-3.5 text-primary" />
                {label}
              </li>
            ))}
          </ul>
        </div>

        <Step number={1} title={online ? "リモート MCP を Claude に登録する" : "Claude に登録する"}>
          {online ? (
            <>
              <p className="text-muted-foreground">
                この Studio のリモート MCP（{remoteUrl}）に接続します。接続時に GitHub
                でログインし、同意画面で原稿リポジトリとブランチを選びます。
              </p>
              <Tabs defaultValue="code" className="min-w-0">
                <TabsList aria-label="登録先" className="grid h-auto w-full max-w-sm grid-cols-2">
                  <TabsTrigger value="code" className="min-w-0 px-2 max-sm:[&_svg]:hidden">
                    <Terminal />
                    Claude Code
                  </TabsTrigger>
                  <TabsTrigger value="desktop" className="min-w-0 px-2 max-sm:[&_svg]:hidden">
                    <BookOpenCheck />
                    Claude Desktop
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="code" className="grid min-w-0 gap-2">
                  <CopyBlock
                    label="Claude Code に登録するコマンド"
                    language="shell"
                    text={remoteCommand}
                  />
                  <p className="text-xs text-muted-foreground">
                    登録後に Claude Code で /mcp を実行し、{mcpServerName}{" "}
                    の認証を選ぶと、ブラウザで同意画面が開きます。
                  </p>
                </TabsContent>
                <TabsContent value="desktop" className="grid min-w-0 gap-2">
                  <CopyBlock label="リモート MCP の URL" language="url" text={remoteUrl} />
                  <p className="text-xs text-muted-foreground">
                    Claude Desktop の設定の「コネクタ」でカスタムコネクタを追加し、この URL
                    を入力します。追加後に「接続」を選ぶと、ブラウザで同意画面が開きます。
                  </p>
                </TabsContent>
              </Tabs>
              <p className="text-xs text-muted-foreground">
                書き込みは PR の作成までです。ほかの MCP クライアントでも、Streamable HTTP の URL
                として登録できます（OAuth 2.1 の認可に対応している必要があります）。
              </p>
              <details className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-medium text-foreground">
                  手元の原稿をローカルで使う場合
                </summary>
                <div className="mt-2 grid gap-2">
                  <p>
                    原稿リポジトリを clone し、/path/to/manuscripts
                    をそのディレクトリに置き換えて登録します。
                  </p>
                  <CopyBlock
                    label="ローカル MCP を Claude Code に登録するコマンド"
                    language="shell"
                    text={registration.claudeCode}
                  />
                </div>
              </details>
            </>
          ) : (
            <>
              <p className="text-muted-foreground">
                {server
                  ? "この Studio が開いている原稿ディレクトリ用のコマンドです。"
                  : "パスを原稿ディレクトリに置き換えて登録してください。"}
              </p>
              <Tabs defaultValue="code" className="min-w-0">
                <TabsList aria-label="登録先" className="grid h-auto w-full max-w-sm grid-cols-2">
                  <TabsTrigger value="code" className="min-w-0 px-2 max-sm:[&_svg]:hidden">
                    <Terminal />
                    Claude Code
                  </TabsTrigger>
                  <TabsTrigger value="desktop" className="min-w-0 px-2 max-sm:[&_svg]:hidden">
                    <BookOpenCheck />
                    Claude Desktop
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="code" className="grid min-w-0 gap-2">
                  <CopyBlock
                    label="Claude Code に登録するコマンド"
                    language="shell"
                    text={registration.claudeCode}
                  />
                  <p className="text-xs text-muted-foreground">
                    ターミナルで実行します。macOS・Linux のシェル向けです。Windows
                    でパスに「'」を含む場合は Claude Desktop の設定を使ってください。
                  </p>
                </TabsContent>
                <TabsContent value="desktop" className="grid min-w-0 gap-2">
                  <CopyBlock
                    label="Claude Desktop の claude_desktop_config.json"
                    language="json"
                    text={registration.claudeDesktop}
                  />
                  <p className="text-xs text-muted-foreground">
                    claude_desktop_config.json の mcpServers に追加し、Claude Desktop
                    を再起動します。
                  </p>
                </TabsContent>
              </Tabs>
            </>
          )}
        </Step>

        <Step number={2} title="Claude でプロンプトを呼び出す">
          <ul className="grid gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {mcpPrompts.map(({ name, summary }) => {
              const { icon: Icon, tone } = promptStyles[name] ?? promptStyles.rewrite_manuscript;
              return (
                <li key={name} className="flex gap-2.5 rounded-md bg-muted/50 p-2.5">
                  <span
                    className={
                      "flex size-8 shrink-0 items-center justify-center rounded-md ring-1 " + tone
                    }
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-xs leading-snug">{summary}</span>
                    <code translate="no" className="text-[11px] break-words text-muted-foreground">
                      /mcp__{mcpServerName}__
                      <wbr />
                      {name}
                    </code>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">
            Claude Code では、続けて原稿の ID（例: articles/foo.md）を入力します。
          </p>
        </Step>

        <Step number={3} title="提案を確認して保存する">
          <p className="text-muted-foreground">
            {online
              ? "提案は Zenn 記法の欠落や YAML ヘッダーの混入を Studio が検証してから表示されます。承認すると zenn-studio/mcp/ のブランチと PR が作られるので、GitHub で確認してマージしてください。"
              : "提案は Zenn 記法の欠落や YAML ヘッダーの混入を Studio が検証してから表示されます。承認すると Claude が原稿に書き込みます。"}
          </p>
        </Step>

        <details className="group/tools rounded-md bg-muted/50">
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-2 font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
            使われる MCP ツール（{mcpTools.length}）
            <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/tools:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="grid gap-3 border-t border-border/70 px-3 py-3">
            {(Object.keys(mcpToolGroups) as McpToolGroup[]).map((group) => (
              <div key={group} className="grid gap-1.5">
                <Badge className={groupTones[group]}>{mcpToolGroups[group]}</Badge>
                <ul className="grid gap-1">
                  {mcpTools
                    .filter((tool) => tool.group === group)
                    .map(({ name, summary }) => (
                      <li key={name} className="text-xs">
                        <code translate="no" className="rounded bg-muted px-1 py-0.5 text-[11px]">
                          {name}
                        </code>
                        <span className="text-muted-foreground"> {summary}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      </CollapsibleContent>
    </Collapsible>
  );
}
