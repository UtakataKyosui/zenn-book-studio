import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Copy } from "lucide-react";
import {
  mcpPrompts,
  mcpRegistration,
  mcpServerName,
  mcpTools,
} from "@utakatakyosui/zenn-book-mcp/catalog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { api } from "@/lib/api";

/** Shown when the server does not say how it was started, such as the online version. */
const fallbackServer = {
  command: "npx",
  args: ["-y", "@utakatakyosui/zenn-book-studio", "mcp", "/path/to/manuscripts"],
};

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Button
          size="sm"
          variant="ghost"
          aria-label={label + "をコピー"}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              },
              () => setCopied(false),
            )
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "コピーしました" : "コピー"}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs whitespace-pre">{text}</pre>
    </div>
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
  return (
    <Collapsible id="mcp-guide" className="rounded-lg border bg-background">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium"
        >
          Claude のサブスクで使う（MCP 連携）
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 px-3 pb-3 text-sm">
        <p className="text-muted-foreground">
          Claude Pro / Max のサブスク用トークンは Studio
          に入力できません（第三者のアプリがモデルを呼び出すために使うことは規約で認められていません）。Claude
          Code や Claude Desktop に Studio の MCP サーバーを登録すると、この AI
          執筆補助と保存前チェックの AI 校正を Claude 側で実行できます。Studio
          はモデルを呼ばず、原稿の取得と Zenn
          記法の保護・提案の検証だけを行い、原稿の保存もしません。API キーや API 利用料は不要です。
        </p>
        {online ? (
          <p>
            オンライン版では MCP
            連携を使えません。手元の原稿ディレクトリで次のコマンドを登録してください（パスは原稿ディレクトリに置き換えます）。
          </p>
        ) : server ? (
          <p>この Studio が開いている原稿ディレクトリ用のコマンドです。</p>
        ) : (
          <p>パスを原稿ディレクトリに置き換えて登録してください。</p>
        )}
        <CopyBlock label="Claude Code に登録するコマンド" text={registration.claudeCode} />
        <p className="text-muted-foreground">
          コマンドは macOS・Linux のシェル向けです。Windows でパスに「'」を含む場合は、下の Claude
          Desktop の設定を使ってください。
        </p>
        <CopyBlock
          label="Claude Desktop の claude_desktop_config.json"
          text={registration.claudeDesktop}
        />
        <div className="grid gap-1">
          <span className="font-medium">Claude で使うプロンプト</span>
          <ul className="grid gap-1">
            {mcpPrompts.map(({ name, summary }) => (
              <li key={name}>
                <code className="text-xs">
                  /mcp__{mcpServerName}__{name}
                </code>
                <span className="text-muted-foreground"> — {summary}</span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Claude Code では、原稿の ID（例: articles/foo.md）を続けて入力します。
          </p>
        </div>
        <div className="grid gap-1">
          <span className="font-medium">MCP ツール</span>
          <ul className="grid gap-1">
            {mcpTools.map(({ name, summary }) => (
              <li key={name}>
                <code className="text-xs">{name}</code>
                <span className="text-muted-foreground"> — {summary}</span>
              </li>
            ))}
          </ul>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
