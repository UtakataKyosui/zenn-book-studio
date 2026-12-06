import { BookOpen, FileText, ArrowUpRight, GitBranch, Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, type LibraryIndex } from "@/lib/api";
import type { SearchDocument } from "@/lib/semantic-search";
import { summarizeTopics } from "@/lib/topic-filter";
import { coverUrl } from "../../shared/book-cover";

const ALL = "__all__";
const publicationOptions = {
  all: "すべて",
  published: "公開済み",
  draft: "未公開",
  unknown: "公開状態不明",
};
const articleTypeOptions = { [ALL]: "すべて", tech: "tech（技術記事）", idea: "idea（アイデア）" };

/** Where a draft came from. Shows nothing while loading, or when GitHub cannot tell. */
function OriginBranch({ id }: { id: string }) {
  const origin = useQuery({
    queryKey: ["origin-branch", id],
    queryFn: () => api.originBranch(id),
    staleTime: 5 * 60_000,
  });
  if (!origin.data) return null;
  return (
    <p className="mt-1 flex w-full items-center gap-1 text-sm text-muted-foreground">
      <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate" title={origin.data}>
        {origin.data}
      </span>
    </p>
  );
}

const CARD_TOPIC_LIMIT = 3;

/** Topics on a card: a single row of the first few, with the rest folded into "+N". */
function TopicBadges({ topics }: { topics: string[] | undefined }) {
  const { shown, hidden } = summarizeTopics(topics, CARD_TOPIC_LIMIT);
  if (shown.length === 0) return null;
  return (
    <div className="mt-3 flex h-5 w-full min-w-0 items-center gap-1 overflow-hidden">
      {shown.map((topic) => (
        <Badge key={topic} variant="outline" className="min-w-0 max-w-32 shrink">
          <span className="truncate">{topic}</span>
        </Badge>
      ))}
      {hidden.length > 0 && (
        <Badge variant="secondary" title={hidden.join(", ")}>
          +{hidden.length}
        </Badge>
      )}
    </div>
  );
}

export function Dashboard({
  library,
  disabled,
  onSelect,
}: {
  library?: LibraryIndex;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const [kind, setKind] = useState("本");
  const [publication, setPublication] = useState("all");
  const [articleType, setArticleType] = useState("");
  const [topic, setTopic] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<string[] | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const job = useRef<AbortController | null>(null);
  const cancel = () => {
    job.current?.abort();
    job.current = null;
    setProgress("");
    setResult(null);
    setError("");
  };
  useEffect(() => {
    job.current?.abort();
    job.current = null;
    setResult(null);
    setProgress("");
    setError("");
    return () => job.current?.abort();
  }, [library]);
  const files = library?.files ?? [];
  const books = [
    ...new Set(files.filter((id) => id.startsWith("books/")).map((id) => id.split("/")[1]!)),
  ];
  const articles = files.filter((id) => id.startsWith("articles/") && id.endsWith(".md"));
  const matches = (text: string) =>
    text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const entries = [
    ...books.map((slug) => ({
      id: files.includes(`books/${slug}/config.yaml`)
        ? `books/${slug}/config.yaml`
        : files.find((id) => id.startsWith(`books/${slug}/`))!,
      title: library?.bookTitles?.[slug] ?? slug,
      label: slug,
      detail: `${files.filter((id) => id.startsWith(`books/${slug}/`) && id.endsWith(".md")).length} 章`,
      kind: "本",
    })),
    ...articles.map((id) => ({
      id,
      title: library?.articleTitles?.[id] ?? id.slice(9, -3),
      label: id.slice("articles/".length),
      detail: "Markdown",
      kind: "記事",
    })),
  ];
  const topics = [
    ...new Set(
      entries
        .filter((entry) => entry.kind === kind)
        .flatMap((entry) => library?.manuscriptMetadata?.[entry.id]?.topics ?? []),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const topicOptions = [
    { value: ALL, label: "すべて" },
    ...topics.map((topic) => ({
      value: topic,
      label: topic,
    })),
  ];
  const current = entries.filter((entry) => {
    if (entry.kind !== kind) return false;
    const metadata = library?.manuscriptMetadata?.[entry.id];
    if (kind === "記事" && articleType && metadata?.type !== articleType) return false;
    if (topic && !metadata?.topics.includes(topic)) return false;
    const published = library?.publicationStatus?.[entry.id];
    return (
      publication === "all" ||
      (publication === "published" && published === true) ||
      (publication === "draft" && published === false) ||
      (publication === "unknown" && published === undefined)
    );
  });
  const visible = result
    ? result.flatMap((id) => current.filter((entry) => entry.id === id))
    : current.filter((entry) => matches(`${entry.title} ${entry.label}`));

  async function findSimilar() {
    cancel();
    if (!search.trim() || !current.length) return;
    const controller = new AbortController();
    job.current = controller;
    setProgress("検索する原稿を読み込み中…");
    try {
      const documents: SearchDocument[] = current.map((entry) => ({
        id: entry.id,
        title: entry.title,
        sources: [],
      }));
      const tasks = documents.flatMap((document) => {
        const paths = document.id.startsWith("books/")
          ? files.filter(
              (id) =>
                id.startsWith(document.id.split("/").slice(0, 2).join("/") + "/") &&
                (id.endsWith(".md") || id.endsWith("/config.yaml")),
            )
          : [document.id];
        return paths.map((id) => ({ document, id }));
      });
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(4, tasks.length) }, async () => {
          while (next < tasks.length && !controller.signal.aborted) {
            const task = tasks[next++]!;
            task.document.sources.push(await api.read(task.id, controller.signal));
          }
        }),
      );
      if (controller.signal.aborted) return;
      const { semanticSearch } = await import("@/lib/semantic-search");
      const ids = await semanticSearch(search.trim(), documents, controller.signal, (message) => {
        if (!controller.signal.aborted) setProgress(message);
      });
      if (!controller.signal.aborted) setResult(ids);
    } catch (cause) {
      controller.abort();
      if (job.current === controller)
        setError(cause instanceof Error ? cause.message : "意味検索に失敗しました。");
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress("");
      }
    }
  }
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold">原稿一覧</h1>
      <p className="mt-2 text-muted-foreground">記事や本を選んで、執筆をつづけましょう。</p>
      <Tabs
        value={kind}
        onValueChange={(next) => {
          if (next !== "本" && next !== "記事") return;
          cancel();
          setKind(next);
          setTopic("");
        }}
      >
        <div className="mt-8 mb-2 flex flex-wrap items-center gap-x-6 gap-y-4">
          <TabsList aria-label="原稿の種類">
            <TabsTrigger value="本">
              <BookOpen />本 ({books.length})
            </TabsTrigger>
            <TabsTrigger value="記事">
              <FileText />
              記事 ({articles.length})
            </TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-2 text-sm">
            <Label htmlFor="filter-publication">公開状態</Label>
            <Select
              value={publication}
              items={publicationOptions}
              onValueChange={(value) => {
                cancel();
                setPublication(value ?? "all");
              }}
            >
              <SelectTrigger id="filter-publication">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(publicationOptions).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {kind === "記事" && (
            <div className="flex items-center gap-2 text-sm">
              <Label htmlFor="filter-type">記事の種類（type）</Label>
              <Select
                value={articleType || ALL}
                items={articleTypeOptions}
                onValueChange={(value) => {
                  cancel();
                  setArticleType(value === ALL ? "" : (value ?? ""));
                }}
              >
                <SelectTrigger id="filter-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(articleTypeOptions).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <Label htmlFor="filter-topic">トピック</Label>
            <Select
              value={topic || ALL}
              items={topicOptions}
              onValueChange={(value) => {
                cancel();
                setTopic(value === ALL ? "" : (value ?? ""));
              }}
            >
              <SelectTrigger id="filter-topic" className="min-w-0 max-w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {topicOptions.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <form
            className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto"
            onSubmit={(event) => {
              event.preventDefault();
              void findSimilar();
            }}
          >
            <div className="relative flex-1 sm:w-80">
              <Search
                className="absolute left-3 top-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="記事・本を検索"
                placeholder="キーワードや探したい内容を入力"
                className="pl-9"
                value={search}
                onChange={(event) => {
                  cancel();
                  setSearch(event.target.value);
                }}
              />
            </div>
            <Button
              type="submit"
              disabled={!library || !search.trim() || !current.length || !!progress}
            >
              意味検索
            </Button>
            {(progress || result) && (
              <Button type="button" variant="outline" onClick={cancel}>
                {progress ? "キャンセル" : "通常の検索に戻る"}
              </Button>
            )}
          </form>
        </div>
        <p className="mb-6 text-xs text-muted-foreground sm:ml-auto sm:max-w-md sm:text-right">
          入力中はタイトル・ファイル名で絞り込み。「意味検索」で本文も含めて探せます。初回はモデルをダウンロードします。原稿と検索語はブラウザ内で処理し、外部への送信やモデルの学習には使いません。
        </p>
        <p role="status" aria-live="polite" className="mb-3 text-sm text-muted-foreground">
          {progress ||
            (result ? "意味の近い順（上位20件）。関連の薄い原稿が含まれることもあります。" : "")}
        </p>
        {error && (
          <Alert variant="destructive" className="mb-3">
            {error}
          </Alert>
        )}
        <TabsContent key={kind} value={kind}>
          {!library ? (
            <p role="status">原稿を読み込み中…</p>
          ) : visible.length === 0 ? (
            <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
              {search.trim() || publication !== "all" || topic || (kind === "記事" && articleType)
                ? "一致する記事・本がありません。"
                : `${kind}がありません。「${kind}を作成」から執筆をはじめましょう。`}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((entry) => {
                const Icon = entry.kind === "本" ? BookOpen : FileText;
                const png = library.bookCovers?.[entry.label];
                const cover = png || library.bookJpegCovers?.[entry.label];
                return (
                  <Button
                    key={entry.id}
                    variant="outline"
                    data-dashboard-id={entry.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelect(entry.id)}
                    className="h-auto min-w-0 flex-col items-start justify-start gap-0 rounded-xl p-6 text-left whitespace-normal hover:border-primary hover:bg-accent"
                  >
                    <div className="mb-6 flex w-full items-center gap-2 text-sm text-muted-foreground">
                      <Icon className="size-5 text-primary" />
                      {entry.kind}
                      <Badge
                        variant={
                          library.publicationStatus?.[entry.id] === true ? "default" : "secondary"
                        }
                      >
                        {library.publicationStatus?.[entry.id] === true
                          ? "公開済み"
                          : library.publicationStatus?.[entry.id] === false
                            ? "未公開"
                            : "公開状態不明"}
                      </Badge>
                      <ArrowUpRight className="ml-auto size-4" />
                    </div>
                    {entry.kind === "本" && cover && (
                      <img
                        loading="lazy"
                        src={coverUrl(entry.label, cover, png ? "cover.png" : "cover.jpeg")}
                        alt={`${entry.title}の表紙`}
                        className="mb-3 h-44 w-full rounded-md bg-muted object-contain"
                      />
                    )}
                    <h2 className="w-full break-words text-lg font-semibold">{entry.title}</h2>
                    <p className="mt-2 w-full truncate text-sm text-muted-foreground">
                      {entry.label}
                    </p>
                    {library.publicationStatus?.[entry.id] === false && (
                      <OriginBranch id={entry.id} />
                    )}
                    <TopicBadges topics={library.manuscriptMetadata?.[entry.id]?.topics} />
                    <p className="mt-6 text-xs text-muted-foreground">{entry.detail} · 編集する</p>
                  </Button>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </main>
  );
}
