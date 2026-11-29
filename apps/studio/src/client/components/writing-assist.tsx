import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type { z } from "zod";
import type { GenerateWritingSuggestionBody } from "../../shared/api.zod";

type WritingRequest = z.input<typeof GenerateWritingSuggestionBody>;
type Task = WritingRequest["task"];
type Model = WritingRequest["model"];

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
};

const providers = [
  { prefix: "anthropic/", label: "Claude", keyLabel: "Claude Console" },
  { prefix: "openai/", label: "OpenAI", keyLabel: "OpenAI Platform" },
] as const;

const isClaude = (model: Model) => model.startsWith("anthropic/");

export function WritingAssist({
  body,
  onClose,
  onApply,
}: {
  body: string;
  onClose: () => void;
  onApply: (task: Exclude<Task, "review">, suggestion: string) => void;
}) {
  const [model, setModel] = useState<Model>("anthropic/claude-sonnet-5-5");
  const [apiKey, setApiKey] = useState("");
  const [task, setTask] = useState<Task>("review");
  const [instruction, setInstruction] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setSuggestion("");
    setMessage("");
    try {
      const result = await api.writingSuggestion(
        { model, apiKey: apiKey.trim(), task, body, instruction },
        controller.signal,
      );
      if (!controller.signal.aborted) setSuggestion(result);
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>AI 執筆補助</DialogTitle>
          <DialogDescription>
            本文と追加の要望を選んだモデルの提供元へ送信します。API
            の利用料はサブスクとは別に計算されます。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="writing-model">モデル</Label>
              <select
                id="writing-model"
                className="rounded-md border bg-background px-2 py-1"
                value={model}
                disabled={pending}
                onChange={(event) => {
                  const nextModel = event.target.value as Model;
                  if (isClaude(nextModel) !== isClaude(model)) setApiKey("");
                  setModel(nextModel);
                  setSuggestion("");
                  setMessage("");
                }}
              >
                {providers.map(({ prefix, label }) => (
                  <optgroup key={prefix} label={label}>
                    {Object.entries(models)
                      .filter(([id]) => id.startsWith(prefix))
                      .map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="writing-task">依頼内容</Label>
              <select
                id="writing-task"
                className="rounded-md border bg-background px-2 py-1"
                value={task}
                disabled={pending}
                onChange={(event) => {
                  setTask(event.target.value as Task);
                  setSuggestion("");
                  setMessage("");
                }}
              >
                <option value="review">校正・改善点</option>
                <option value="rewrite">本文の推敲</option>
                <option value="continue">続きを書く</option>
              </select>
            </div>
          </div>
          <Label htmlFor="writing-api-key">
            {providers[isClaude(model) ? 0 : 1].keyLabel} の API キー
          </Label>
          <Input
            id="writing-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={512}
            value={apiKey}
            disabled={pending}
            onChange={(event) => setApiKey(event.target.value)}
          />
          <p className="text-sm text-muted-foreground">キーはこの画面を閉じると破棄されます。</p>
          <Label htmlFor="writing-instruction">追加の要望（任意）</Label>
          <Textarea
            id="writing-instruction"
            value={instruction}
            maxLength={2000}
            disabled={pending}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <Button onClick={generate} disabled={pending || !apiKey.trim() || body.length > 60_000}>
            {pending ? "生成中…" : "提案を生成"}
          </Button>
          {body.length > 60_000 && <p>送信できる本文は60,000文字までです。</p>}
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          {suggestion && (
            <>
              <Label htmlFor="writing-suggestion">提案</Label>
              <Textarea
                id="writing-suggestion"
                className="h-56 font-mono"
                value={suggestion}
                onChange={(event) => setSuggestion(event.target.value)}
              />
            </>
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
