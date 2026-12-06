import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { McpGuide } from "@/components/mcp-guide";
import { Textarea } from "@/components/ui/textarea";
import { api, type WritingComparison, type WritingFinding } from "@/lib/api";
import type { z } from "zod";
import type { GenerateWritingSuggestionBody } from "../../shared/api.zod";
import { writingProvider, type KeyedWritingProvider } from "../../shared/writing-assist";
import { lineDiff } from "@/lib/line-diff";
import {
  defaultWritingModel,
  modelReady,
  resolveWritingModel,
  workersAiUsable,
} from "@/lib/writing-model";
import type { WritingStage } from "../../shared/writing-progress";

type WritingRequest = z.input<typeof GenerateWritingSuggestionBody>;
type Task = WritingRequest["task"];
type Model = WritingRequest["model"];
type Effort = NonNullable<WritingRequest["effort"]>;

const models: Record<Model, string> = {
  "anthropic/claude-sonnet-5-5": "Claude Sonnet 5.5",
  "anthropic/claude-opus-5-5": "Claude Opus 5.5",
  "anthropic/claude-haiku-5-5": "Claude Haiku 5.5",
  "anthropic/claude-fable-5-2": "Claude Fable 5.2",
  "anthropic/claude-sonnet-4-6": "Claude Sonnet 4.6",
  "openai/gpt-6.2-sol": "GPT-6.2 Sol",
  "openai/gpt-6.2-astra": "GPT-6.2 Astra",
  "openai/gpt-6.1-terra": "GPT-6.1 Terra",
  "openai/gpt-6-luna": "GPT-6 Luna",
  "openai/gpt-5.4-mini": "GPT-5.4 mini",
  "workers-ai/@cf/openai/gpt-oss-120b": "gpt-oss-120b",
  "workers-ai/@cf/openai/gpt-oss-20b": "gpt-oss-20b（低遅延）",
  "workers-ai/@cf/zai-org/glm-4.7-flash": "GLM-4.7 Flash",
  "workers-ai/@cf/zai-org/glm-5.3": "GLM-5.3",
  "workers-ai/@cf/qwen/qwen3.8-27b": "Qwen3.8 27B",
  "workers-ai/@cf/google/gemma-4-26b-a4b-it": "Gemma 4 26B",
  "workers-ai/@cf/deepseek-ai/deepseek-v4.1-flash-1017": "DeepSeek V4.1 Flash",
};

const providers = {
  anthropic: {
    label: "Claude",
    keyLabel: "Claude Console",
    keyUrl: "https://platform.claude.com/",
  },
  openai: {
    label: "OpenAI",
    keyLabel: "OpenAI Platform",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  "workers-ai": { label: "Cloudflare Workers AI" },
} as const;

const modelKey = "zenn-studio:writing-model";

/** The model the writer chose last time, if it is still one of ours. */
function rememberedModel() {
  try {
    const stored = localStorage.getItem(modelKey);
    return stored && stored in models ? (stored as Model) : null;
  } catch {
    return null;
  }
}

function rememberModel(model: Model) {
  try {
    localStorage.setItem(modelKey, model);
  } catch {
    /* Private windows may refuse storage; the choice then lasts for this dialog only. */
  }
}

const efforts: Record<Effort | "", string> = {
  "": "モデルの既定",
  low: "浅い（速い）",
  medium: "標準",
  high: "深い（時間がかかる）",
};

type Step = { stage: WritingStage; label: string };
const researchStep: Step = { stage: "research", label: "リンク先を取得" };
const validateStep: Step = { stage: "validate", label: "YAML・Zenn 記法を確認" };
const rewriteSteps: Step[] = [{ stage: "draft", label: "推敲案を生成" }, validateStep];
const localWorkersAi = { anthropic: false, openai: false, workersAi: true };

const reviewSteps: Step[] = [
  { stage: "draft", label: "通常案を生成" },
  { stage: "review", label: "原文と照合して独立レビュー" },
  validateStep,
];
const repairStep: Step = { stage: "repair", label: "Zenn 記法の修正を依頼中" };

const severities = {
  high: { label: "重要度: 高", variant: "destructive" },
  medium: { label: "重要度: 中", variant: "secondary" },
  low: { label: "重要度: 低", variant: "outline" },
} as const;

/** The body with the finding's suggestion in place of its quote, when the quote occurs exactly once. */
function appliedFinding(body: string, { quote, suggestion, needsVerification }: WritingFinding) {
  if (needsVerification || !suggestion.trim() || suggestion === quote) return null;
  const at = body.indexOf(quote);
  if (at < 0 || body.indexOf(quote, at + 1) >= 0) return null;
  return body.slice(0, at) + suggestion + body.slice(at + quote.length);
}

/** What replacing the body would change, so the writer can check before applying a rewrite. */
function SuggestionDiff({ body, suggestion }: { body: string; suggestion: string }) {
  const lines = lineDiff(body, suggestion);
  const added = lines.filter((line) => line.kind === "added").length;
  const removed = lines.filter((line) => line.kind === "removed").length;
  return (
    <details className="rounded-md border text-sm">
      <summary className="cursor-pointer list-none rounded-md px-3 py-2 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
        変更点を確認（<span className="text-emerald-800">+{added} 行</span> /{" "}
        <span className="text-red-800">−{removed} 行</span>）
      </summary>
      <ol
        aria-label="提案による変更点"
        className="max-h-64 overflow-y-auto border-t font-mono text-xs"
      >
        {lines.map((line, index) =>
          line.kind === "same" ? null : (
            <li
              key={index}
              className={
                line.kind === "added"
                  ? "bg-emerald-50 px-3 py-0.5 whitespace-pre-wrap text-emerald-900"
                  : "bg-red-50 px-3 py-0.5 whitespace-pre-wrap text-red-900 line-through decoration-red-300"
              }
            >
              <span aria-hidden="true">{line.kind === "added" ? "+ " : "− "}</span>
              <span className="sr-only">{line.kind === "added" ? "追加: " : "削除: "}</span>
              {line.text || " "}
            </li>
          ),
        )}
      </ol>
    </details>
  );
}

export function WritingAssist({
  body,
  online,
  onClose,
  onApply,
  saveCheck,
}: {
  body: string;
  online: boolean;
  onClose: () => void;
  /** `finding` marks one review fix, after which the dialog stays open for the next one. */
  onApply: (
    task: Exclude<Task, "review">,
    suggestion: string,
    options?: { finding: boolean },
  ) => void;
  saveCheck?: {
    content: ReactNode;
    ready: boolean;
    /** The save button's label, e.g. "保存" or "保存して表示". */
    action: string;
    onSave: () => Promise<void>;
  };
}) {
  const [model, setModel] = useState<Model>(() => {
    const remembered = rememberedModel();
    return remembered && writingProvider(remembered) !== "workers-ai"
      ? remembered
      : defaultWritingModel;
  });
  const [apiKey, setApiKey] = useState("");
  const [accountId, setAccountId] = useState("");
  const [task, setTask] = useState<Task>("review");
  const [instruction, setInstruction] = useState("");
  const [draftText, setDraftText] = useState("");
  const [compare, setCompare] = useState(false);
  const [effort, setEffort] = useState<Effort | "">("");
  const [research, setResearch] = useState(false);
  const [skipStyleGuide, setSkipStyleGuide] = useState(false);
  const [steps, setSteps] = useState<Step[]>(reviewSteps);
  const [comparison, setComparison] = useState<WritingComparison | null>(null);
  const [findings, setFindings] = useState<WritingFinding[] | null>(null);
  const [stage, setStage] = useState<WritingStage | null>(null);
  const [finished, setFinished] = useState(false);
  const [variant, setVariant] = useState<keyof WritingComparison>("draft");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [updatingKey, setUpdatingKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restored, setRestored] = useState(false);
  const autoChecked = useRef(false);
  const request = useRef<AbortController>(null);
  const queryClient = useQueryClient();
  const keys = useQuery({
    queryKey: ["writing-keys"],
    queryFn: api.writingKeys,
    enabled: online,
    retry: false,
  });
  const styleGuide = useQuery({ queryKey: ["style-guide"], queryFn: api.styleGuide, retry: false });
  const applyingStyleGuide = styleGuide.data?.available === true && !skipStyleGuide;
  const provider = writingProvider(model);
  /** Workers AI takes the user's Cloudflare account ID and API token, which are never saved. */
  const keyProvider: KeyedWritingProvider | null = provider === "workers-ai" ? null : provider;
  const cloudflareCredentials = provider === "workers-ai";
  const accountIdValid = /^[0-9a-f]{32}$/.test(accountId.trim());
  // The local server's own Cloudflare sign-in; the online Worker reports its login through `keys`.
  const localCloudflare = useQuery({
    queryKey: ["local-cloudflare"],
    queryFn: api.localCloudflareStatus,
    enabled: !online,
    retry: false,
  });
  const localLogin = online ? undefined : localCloudflare.data;
  const localSignedIn = localLogin?.signedIn === true;
  /** Signed in and nothing typed: the server calls Workers AI as the signed-in account. */
  const usingLocalLogin = localSignedIn && !apiKey.trim() && !accountId.trim();
  const [chosenAccount, setChosenAccount] = useState("");
  const available = online ? keys.data : usingLocalLogin ? localWorkersAi : undefined;
  const saved = keyProvider !== null && available?.[keyProvider] === true;
  const workersAiAvailable = online && workersAiUsable(available);
  const cloudflareLogin = online && keys.data?.cloudflareLogin === true;
  const cloudflareConnected = cloudflareLogin && workersAiAvailable;
  /** Whether a request could be sent without the writer entering anything. */
  const ready = modelReady(model, available);
  const busy = pending || updatingKey || saving;
  const suggestion = comparison?.[variant].text ?? draftText;
  const activeStep = steps.findLastIndex((step) => step.stage === stage);

  async function updateKey(value: string | null) {
    if (!keyProvider) return;
    setUpdatingKey(true);
    setMessage("");
    try {
      await api.updateWritingKey({ provider: keyProvider, apiKey: value });
      setApiKey("");
      await queryClient.invalidateQueries({ queryKey: ["writing-keys"] });
      setMessage(value ? "API キーを保存しました" : "保存済みの API キーを削除しました");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdatingKey(false);
    }
  }

  // The login finishes in another tab and expires after an hour; the writer coming back to this one is the cue to recheck it.
  useEffect(() => {
    if (!cloudflareLogin) return;
    const check = () => void keys.refetch();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [cloudflareLogin]);

  async function cloudflareLogout() {
    setUpdatingKey(true);
    setMessage("");
    try {
      await api.cloudflareLogout();
      await queryClient.invalidateQueries({ queryKey: ["writing-keys"] });
      setMessage("Cloudflare からログアウトしました");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdatingKey(false);
    }
  }

  /** Runs a sign-in action of the local server, then reloads its state. */
  async function updateLocalLogin(action: () => Promise<void>, done?: string) {
    setUpdatingKey(true);
    setMessage("");
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["local-cloudflare"] });
      if (done) setMessage(done);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdatingKey(false);
    }
  }

  async function startLocalLogin() {
    setUpdatingKey(true);
    setMessage("");
    try {
      // The same tab goes to Cloudflare and comes back to this page.
      window.location.assign(
        await api.startLocalCloudflareLogin(window.location.pathname + window.location.search),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      // Leaving the page may be cancelled at the unsaved-changes prompt.
      setUpdatingKey(false);
    }
  }

  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setDraftText("");
    setComparison(null);
    setFindings(null);
    setStage(null);
    setFinished(false);
    setMessage("");
    try {
      const input = {
        model,
        apiKey: apiKey.trim() || undefined,
        ...(cloudflareCredentials && accountId.trim() ? { accountId: accountId.trim() } : {}),
        task,
        body,
        instruction,
        ...(effort && { effort }),
        ...(research && { researchLinks: true }),
        ...(applyingStyleGuide && { styleGuide: true }),
      };
      if (task === "rewrite") {
        const planned = compare ? reviewSteps : rewriteSteps;
        setSteps(research ? [researchStep, ...planned] : planned);
        let current: WritingStage | null = null;
        const onStage = (next: WritingStage) => {
          if (controller.signal.aborted) return;
          // A repair is only listed once it happens, right after the step that failed.
          if (next === "repair") {
            const after = current;
            setSteps((listed) => {
              const failed = listed.findLastIndex((step) => step.stage === after);
              return listed[failed + 1] === repairStep
                ? listed
                : listed.toSpliced(failed + 1, 0, repairStep);
            });
          }
          current = next;
          setStage(next);
        };
        if (compare) {
          const result = await api.compareWritingSuggestion(input, controller.signal, onStage);
          if (!controller.signal.aborted) {
            setComparison(result);
            setVariant("draft");
          }
        } else {
          const result = await api.rewriteWritingSuggestion(input, controller.signal, onStage);
          if (!controller.signal.aborted) setDraftText(result);
        }
        if (!controller.signal.aborted) setFinished(true);
      } else if (task === "review") {
        const result = await api.reviewWriting(input, controller.signal);
        if (!controller.signal.aborted) setFindings(result);
      } else {
        const result = await api.writingSuggestion(input, controller.signal);
        if (!controller.signal.aborted) setDraftText(result);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof Error ? error.message : String(error));
        // A refused sign-in is dropped by the server, so the panel should stop showing it.
        if (!online) void queryClient.invalidateQueries({ queryKey: ["local-cloudflare"] });
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  // The starting model depends on which keys are saved and whether Workers AI is usable, so it waits for the server.
  useEffect(() => {
    if (restored || (online ? keys.isPending : localCloudflare.isPending)) return;
    const start = resolveWritingModel(rememberedModel(), available);
    if (writingProvider(start) !== provider) setApiKey("");
    setModel(start);
    setRestored(true);
  }, [restored, online, keys.isPending, localCloudflare.isPending, available, provider]);

  useEffect(() => {
    if (
      saveCheck &&
      restored &&
      ready &&
      !styleGuide.isPending &&
      body.trim() &&
      body.length <= 60_000 &&
      !autoChecked.current
    ) {
      autoChecked.current = true;
      void generate();
    }
  }, [ready, restored, saveCheck, styleGuide.isPending]);

  async function confirmSave() {
    if (!saveCheck || !saveCheck.ready || busy) return;
    setSaving(true);
    setMessage("");
    try {
      await saveCheck.onSave();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  const manualFields = (
    <>
      <Label htmlFor="writing-account-id">Cloudflare のアカウント ID</Label>
      <Input
        id="writing-account-id"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        value={accountId}
        disabled={busy}
        aria-invalid={accountId.trim() !== "" && !accountIdValid}
        placeholder="32桁の英数字（小文字）"
        onChange={(event) => setAccountId(event.target.value)}
      />
      <Label htmlFor="writing-api-key">Cloudflare の API トークン</Label>
      <p className="-mt-2 text-xs text-muted-foreground">
        トークンは
        <a
          className="mx-1 underline underline-offset-2 hover:text-foreground"
          href="https://dash.cloudflare.com/profile/api-tokens"
          target="_blank"
          rel="noreferrer"
        >
          Cloudflare のダッシュボード
        </a>
        で発行できます。「Workers AI」の Read と「AI Gateway」の Run の権限が必要です。
      </p>
      <Input
        id="writing-api-key"
        type="password"
        autoComplete="off"
        spellCheck={false}
        maxLength={512}
        value={apiKey}
        disabled={busy}
        onChange={(event) => setApiKey(event.target.value)}
      />
      <p className="text-sm text-muted-foreground">
        アカウント ID とトークンはこの画面を閉じると破棄されます。トークンは Cloudflare
        以外には送信しません。
      </p>
    </>
  );

  const localLoginStorage = localLogin?.sessionOnly
    ? "ログイン情報はこの起動の間だけメモリに保持し、保存しません。"
    : "更新用のトークンをこの PC の設定ディレクトリ（~/.config/zenn-book-studio/cloudflare.json、Windows は %APPDATA%）に自分だけが読める権限で保存します。ログアウトすると失効させて削除します。";
  const localLoginPanel = localLogin && (
    <div className="grid gap-2 rounded-md border p-3 text-sm">
      {localLogin.accounts ? (
        <>
          <p>
            Cloudflare のアカウントが複数あります。Workers AI を使うアカウントを選んでください。
          </p>
          <Label htmlFor="writing-cloudflare-account">Cloudflare のアカウント</Label>
          <select
            id="writing-cloudflare-account"
            className="native-select"
            value={chosenAccount || localLogin.accounts[0].id}
            disabled={busy}
            onChange={(event) => setChosenAccount(event.target.value)}
          >
            {localLogin.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}（{account.id}）
              </option>
            ))}
          </select>
          <div>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                updateLocalLogin(
                  () =>
                    api.selectLocalCloudflareAccount(chosenAccount || localLogin.accounts![0].id),
                  "Cloudflare にログインしました",
                )
              }
            >
              このアカウントを使う
            </Button>
          </div>
        </>
      ) : localLogin.signedIn ? (
        <>
          <p>
            Cloudflare にログイン済みです（アカウント {localLogin.accountId}
            ）。あなたのアカウントの Workers AI の枠を使います。アカウント ID と API
            トークンの入力は不要です。
          </p>
          <p className="text-xs text-muted-foreground">{localLoginStorage}</p>
          <div>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                updateLocalLogin(api.localCloudflareLogout, "Cloudflare からログアウトしました")
              }
            >
              Cloudflare からログアウト
            </Button>
          </div>
        </>
      ) : localLogin.configured ? (
        <>
          <p>
            Cloudflare にログインすると、アカウント ID と API
            トークンを入力せずに、あなたのアカウントの Workers AI の枠を使えます。
          </p>
          <p className="text-xs text-muted-foreground">
            この画面から Cloudflare
            の認可画面に移り、終わるとこの画面に戻ります。編集中の内容は先に保存してください。
            {localLoginStorage}
          </p>
          <div>
            <Button variant="outline" disabled={busy} onClick={startLocalLogin}>
              Cloudflare でログイン
            </Button>
          </div>
        </>
      ) : (
        <>
          <div>
            <Button variant="outline" disabled>
              Cloudflare でログイン
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Cloudflare でログインするには、OAuth クライアントの ID を環境変数
            ZENN_STUDIO_CF_CLIENT_ID
            に設定して起動してください（クライアント未設定）。下の入力欄に、アカウント ID と API
            トークンを入力して使えます。
          </p>
        </>
      )}
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{saveCheck ? "保存前チェック" : "AI 執筆補助"}</DialogTitle>
          <DialogDescription>
            {keyProvider
              ? "本文と追加の要望を選んだモデルの提供元へ送信します。API の利用料はサブスクとは別に計算されます。送信データは原則としてモデルの学習に使われません（提供元との契約やデータ共有設定による例外があります）。不正利用の監視などで提供元に保持される場合があります。"
              : "本文と追加の要望を、入力した（またはログインした）Cloudflare アカウントの Workers AI へ送信します。利用料はそのアカウントに課金されます。選べるモデルは Cloudflare の Zero data retention の対象で、AI Gateway のリクエストログにも記録しません。"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {saveCheck?.content}
          <McpGuide online={online} />
          <div className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="writing-model" className="whitespace-nowrap">
                モデル
              </Label>
              <select
                id="writing-model"
                className="native-select"
                value={model}
                disabled={busy}
                onChange={(event) => {
                  const nextModel = event.target.value as Model;
                  if (writingProvider(nextModel) !== provider) setApiKey("");
                  setModel(nextModel);
                  rememberModel(nextModel);
                  setDraftText("");
                  setComparison(null);
                  setFindings(null);
                  setStage(null);
                  setMessage("");
                }}
              >
                {Object.entries(providers).map(([id, { label }]) => (
                  <optgroup key={id} label={label}>
                    {Object.entries(models)
                      .filter(([modelId]) => modelId.startsWith(id + "/"))
                      .map(([modelId, name]) => (
                        <option key={modelId} value={modelId}>
                          {name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="writing-task" className="whitespace-nowrap">
                依頼内容
              </Label>
              <select
                id="writing-task"
                className="native-select"
                value={task}
                disabled={busy || !!saveCheck}
                onChange={(event) => {
                  setTask(event.target.value as Task);
                  setDraftText("");
                  setComparison(null);
                  setFindings(null);
                  setStage(null);
                  setMessage("");
                }}
              >
                <option value="review">校正・改善点（yomiyasu・tsuzuri）</option>
                <option value="rewrite">本文の推敲（yomiyasu・tsuzuri）</option>
                <option value="continue">続きを書く</option>
              </select>
            </div>
          </div>
          {task !== "continue" && (
            <p className="text-sm text-muted-foreground">
              yomiyasu・tsuzuri は、日本語の読みやすさと文の役割・つながりを確かめる校正方針です。
            </p>
          )}
          {keyProvider ? (
            <>
              <Label htmlFor="writing-api-key">{providers[keyProvider].keyLabel} の API キー</Label>
              <p className="-mt-2 text-xs text-muted-foreground">
                キーは
                <a
                  className="mx-1 underline underline-offset-2 hover:text-foreground"
                  href={providers[keyProvider].keyUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {providers[keyProvider].keyLabel}
                </a>
                で発行できます。
              </p>
              <Input
                id="writing-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                maxLength={512}
                value={apiKey}
                disabled={busy}
                placeholder={saved ? "空欄なら保存済みキーを使用" : undefined}
                onChange={(event) => setApiKey(event.target.value)}
              />
              {online ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    {keys.error?.message ??
                      "保存すると、このブラウザで同じ GitHub アカウントから90日間使えます。"}
                  </p>
                  {keys.isSuccess && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        disabled={busy || !apiKey.trim()}
                        onClick={() => updateKey(apiKey.trim())}
                      >
                        {saved ? "保存済みキーを更新" : "このブラウザに保存"}
                      </Button>
                      {saved && (
                        <Button variant="ghost" disabled={busy} onClick={() => updateKey(null)}>
                          保存済みキーを削除
                        </Button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  キーはこの画面を閉じると破棄されます。
                </p>
              )}
            </>
          ) : (
            <>
              {cloudflareLogin && (
                <div className="grid gap-2 rounded-md border p-3 text-sm">
                  {cloudflareConnected ? (
                    <>
                      <p>
                        Cloudflare にログイン済みです（アカウント {keys.data?.cloudflareAccountId}
                        ）。アカウント ID と API トークンの入力は不要です。
                      </p>
                      <div>
                        <Button variant="ghost" disabled={busy} onClick={cloudflareLogout}>
                          Cloudflare からログアウト
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>
                        Cloudflare にログインすると、アカウント ID と API トークンを入力せずに
                        Workers AI を使えます。ログインは別のタブで開きます。
                      </p>
                      <a
                        className={buttonVariants({ variant: "outline", className: "w-fit" })}
                        href="/auth/cloudflare/login"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Cloudflare にログイン
                      </a>
                      <p className="text-xs text-muted-foreground">
                        ログインが終わったら、このタブに戻ってください。ログインは1時間で切れます。
                      </p>
                    </>
                  )}
                </div>
              )}
              {localLoginPanel}
              {cloudflareLogin || localLogin?.configured ? (
                <details className="rounded-md border">
                  <summary className="cursor-pointer list-none rounded-md px-3 py-2 text-sm font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
                    {online
                      ? "アカウント ID と API トークンを入力して使う"
                      : "API トークンを入力する"}
                  </summary>
                  <div className="grid gap-3 border-t px-3 py-3">{manualFields}</div>
                </details>
              ) : (
                manualFields
              )}
            </>
          )}
          <Label htmlFor="writing-instruction">追加の要望（任意）</Label>
          <Textarea
            id="writing-instruction"
            value={instruction}
            maxLength={2000}
            disabled={busy}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <details className="group/advanced rounded-md border">
            <summary className="cursor-pointer list-none rounded-md px-3 py-2 text-sm font-medium outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
              詳細設定（思考深度・リンク先の参照{task === "rewrite" ? "・独立レビュー" : ""}）
            </summary>
            <div className="grid gap-3 border-t px-3 py-3">
              <div className="flex items-center gap-2">
                <Label htmlFor="writing-effort">思考深度</Label>
                <select
                  id="writing-effort"
                  className="native-select"
                  value={effort}
                  disabled={busy}
                  onChange={(event) => setEffort(event.target.value as Effort | "")}
                >
                  {Object.entries(efforts).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={research}
                  disabled={busy}
                  onChange={(event) => setResearch(event.target.checked)}
                />
                本文中のリンク先（最大5件）を取得して参照する
              </Label>
              {research && (
                <p className="text-sm text-muted-foreground">
                  公開ページの本文の抜粋もモデルの提供元へ送信します。
                </p>
              )}
              {task === "rewrite" && (
                <Label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={compare}
                    disabled={busy}
                    onChange={(event) => setCompare(event.target.checked)}
                  />
                  独立レビュー付きで比較する（モデルを2回呼び出します）
                </Label>
              )}
            </div>
          </details>
          {styleGuide.data?.available && (
            <>
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={skipStyleGuide}
                  disabled={busy}
                  onChange={(event) => setSkipStyleGuide(event.target.checked)}
                />
                スタイルガイド（.zenn-studio/style.md）を使わない
              </Label>
              {applyingStyleGuide && (
                <p className="text-sm text-muted-foreground">
                  スタイルガイドを適用中です。内容もモデルの提供元へ送信します。
                  {styleGuide.data.truncated &&
                    `${styleGuide.data.length.toLocaleString()}文字のうち、先頭の4,000文字だけを使います。`}
                </p>
              )}
            </>
          )}
          {styleGuide.error && (
            <p className="text-sm text-muted-foreground">{styleGuide.error.message}</p>
          )}
          <Button
            onClick={generate}
            disabled={
              busy ||
              (keyProvider !== null && !saved && !apiKey.trim()) ||
              (cloudflareCredentials &&
                !workersAiAvailable &&
                !usingLocalLogin &&
                (!accountIdValid || !apiKey.trim())) ||
              body.length > 60_000
            }
          >
            {pending ? "生成中…" : saveCheck ? "yomiyasu・tsuzuriでチェック" : "提案を生成"}
          </Button>
          {((pending && task === "rewrite") || stage) && (
            <div role="status" aria-label="推敲の進捗" className="rounded-md border p-3">
              <ol className="grid gap-2 text-sm">
                {steps.map(({ stage: step, label }, index) => {
                  const status =
                    finished || index < activeStep
                      ? "完了"
                      : index === activeStep
                        ? pending
                          ? "実行中"
                          : "中断"
                        : "待機中";
                  return (
                    <li
                      key={step + index}
                      aria-current={status === "実行中" ? "step" : undefined}
                      className={
                        status === "実行中"
                          ? "flex justify-between gap-2 font-semibold"
                          : "flex justify-between gap-2 text-muted-foreground"
                      }
                    >
                      <span>{label}</span>
                      <span>{status}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {body.length > 60_000 && <p>送信できる本文は60,000文字までです。</p>}
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          {comparison && (
            <div className="grid gap-2">
              <Label htmlFor="writing-variant">比較する提案</Label>
              <select
                id="writing-variant"
                className="native-select"
                value={variant}
                onChange={(event) => setVariant(event.target.value as keyof WritingComparison)}
              >
                <option value="draft">通常案</option>
                <option value="reviewed">独立レビュー後</option>
              </select>
              <p className="text-sm text-muted-foreground">
                通常の生成 {(comparison.draft.elapsedMs / 1000).toFixed(1)} 秒
                {comparison.draft.tokens === undefined
                  ? ""
                  : `、${comparison.draft.tokens.toLocaleString()} トークン`}
                {" / "} 追加レビュー {(comparison.reviewed.elapsedMs / 1000).toFixed(1)} 秒
                {comparison.reviewed.tokens === undefined
                  ? ""
                  : `、${comparison.reviewed.tokens.toLocaleString()} トークン`}
              </p>
            </div>
          )}
          {findings &&
            (findings.length ? (
              <ol aria-label="校正の指摘" className="grid gap-2">
                {findings.map((finding, index) => {
                  const applied = appliedFinding(body, finding);
                  const severity = severities[finding.severity];
                  return (
                    <li key={index} className="grid gap-2 rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap gap-2">
                        <Badge variant={severity.variant}>{severity.label}</Badge>
                        {finding.needsVerification && <Badge variant="outline">要確認</Badge>}
                      </div>
                      <blockquote className="border-l-2 pl-2 whitespace-pre-wrap text-muted-foreground">
                        {finding.quote}
                      </blockquote>
                      <p>{finding.reason}</p>
                      <p className="whitespace-pre-wrap">修正案: {finding.suggestion}</p>
                      {applied !== null && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="justify-self-start"
                          onClick={() => {
                            try {
                              onApply("rewrite", applied, { finding: true });
                            } catch (error) {
                              setMessage(error instanceof Error ? error.message : String(error));
                            }
                          }}
                        >
                          この修正案を本文に反映
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p role="status" className="text-sm">
                指摘なし
              </p>
            ))}
          {(comparison || suggestion) && (
            <>
              <Label htmlFor="writing-suggestion">提案</Label>
              <Textarea
                id="writing-suggestion"
                className="h-56 font-mono"
                value={suggestion}
                onChange={(event) => {
                  const text = event.target.value;
                  if (comparison)
                    setComparison({ ...comparison, [variant]: { ...comparison[variant], text } });
                  else setDraftText(text);
                }}
              />
            </>
          )}
          {task === "rewrite" && suggestion.trim() && (
            <SuggestionDiff body={body} suggestion={suggestion} />
          )}
          {task !== "review" && suggestion.trim() && (
            <Button
              variant="outline"
              onClick={() => {
                try {
                  onApply(task, suggestion);
                } catch (error) {
                  setMessage(error instanceof Error ? error.message : String(error));
                }
              }}
            >
              {task === "rewrite" ? "提案で本文を置き換える" : "本文の末尾に追加"}
            </Button>
          )}
          {saveCheck && (
            <div className="grid gap-2 border-t pt-3">
              <p className="text-sm text-muted-foreground">
                指摘があっても、内容を確認して保存できます。修正案を反映した場合は、もう一度保存前チェックを行います。
              </p>
              {findings !== null ? (
                <Button disabled={busy || !saveCheck.ready} onClick={confirmSave}>
                  {saving ? "保存中…" : "確認して" + saveCheck.action}
                </Button>
              ) : (
                <>
                  <p className="text-sm">
                    AI 校正はまだ終わっていません。キーがない場合や失敗した場合は、AI
                    校正をせずに保存できます。
                  </p>
                  <Button
                    variant="outline"
                    disabled={busy || !saveCheck.ready}
                    onClick={confirmSave}
                  >
                    {saving ? "保存中…" : "AI 校正せずに" + saveCheck.action}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
