import { BookOpen, FileText, ArrowUpRight, GitBranch, Search } from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { cn } from "cn";
import type { LibraryIndex } from "@/lib/api";
import { useWorkspaceApi } from "@/lib/workspace-api";
import type { SearchDocument } from "@/lib/semantic-search";
import { FilterFields, MobileFilterDialog } from "@/components/dashboard-filters";
import { countActiveFilters } from "@/lib/dashboard-filter";
import { DEFAULT_SORT, sortEntries, type SortPreset } from "@/lib/dashboard-sort";
import { collectTopics, matchesTopics, summarizeTopics } from "@/lib/topic-filter";
import { coverUrl } from "../../shared/book-cover";

/** Where a draft came from. Shows nothing while loading, or when GitHub cannot tell. */
function OriginBranch({ id, className }: { id: string; className?: string }) {
  const api = useWorkspaceApi();
  const origin = useQuery({
    queryKey: ["origin-branch", api.workspace, id],
    queryFn: () => api.originBranch(id),
    staleTime: 5 * 60_000,
  });
  if (!origin.data) return null;
  return (
    <p
      className={cn("mt-1 flex w-full items-center gap-1 text-sm text-muted-foreground", className)}
    >
      <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate" title={origin.data}>
        {origin.data}
      </span>
    </p>
  );
}

const CARD_TOPIC_LIMIT = 3;
const HISTORY_CONCURRENCY = 4;

/** Topics on a card: a single row of the first few, with the rest folded into "+N". */
function TopicBadges({ topics, className }: { topics: string[] | undefined; className?: string }) {
  const { shown, hidden } = summarizeTopics(topics, CARD_TOPIC_LIMIT);
  if (shown.length === 0) return null;
  return (
    <div
      className={cn("mt-3 flex h-5 w-full min-w-0 items-center gap-1 overflow-hidden", className)}
    >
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

/** Cards in the shape of the dashboard's, shown until the library arrives. */
function DashboardSkeleton() {
  return (
    <div role="status" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
      <span className="sr-only">原稿を読み込み中…</span>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <div
          key={n}
          aria-hidden="true"
          className="grid gap-3 rounded-xl border bg-background p-6"
          style={{ animationDelay: n * 80 + "ms" }}
        >
          <div className="flex items-center gap-2">
            <div className="skeleton size-5" />
            <div className="skeleton h-4 w-10" />
            <div className="skeleton ml-2 h-5 w-14 rounded-full" />
          </div>
          <div className="skeleton mt-3 h-6 w-4/5" />
          <div className="skeleton h-4 w-1/2" />
          <div className="skeleton mt-4 h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function Dashboard({
  library,
  disabled,
  onSelect,
  onPrefetch,
}: {
  library?: LibraryIndex;
  disabled: boolean;
  onSelect: (id: string) => void;
  /** The pointer or focus is on a manuscript's card: it is likely to be opened next. */
  onPrefetch?: (id: string) => void;
}) {
  const [kind, setKind] = useState("本");
  const api = useWorkspaceApi();
  const [publication, setPublication] = useState("all");
  const [articleType, setArticleType] = useState("");
  const [workScope, setWorkScope] = useState("all");
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [sort, setSort] = useState<SortPreset>(DEFAULT_SORT);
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
  const topics = collectTopics(
    entries
      .filter((entry) => entry.kind === kind)
      .map((entry) => library?.manuscriptMetadata?.[entry.id]?.topics ?? []),
  );
  const current = entries.filter((entry) => {
    if (entry.kind !== kind) return false;
    const metadata = library?.manuscriptMetadata?.[entry.id];
    if (kind === "記事" && articleType && metadata?.type !== articleType) return false;
    if (kind === "記事" && workScope === "work" && !metadata?.publicationName) return false;
    if (kind === "記事" && workScope === "personal" && metadata?.publicationName) return false;
    if (!matchesTopics(metadata?.topics, selectedTopics)) return false;
    const published = library?.publicationStatus?.[entry.id];
    return (
      publication === "all" ||
      (publication === "published" && published === true) ||
      (publication === "draft" && published === false) ||
      (publication === "unknown" && published === undefined)
    );
  });
  const matching = current.filter((entry) => matches(`${entry.title} ${entry.label}`));
  // Only published manuscripts without a published_at need their history read, and only to sort.
  const historyIds =
    sort === "published" && !result
      ? matching
          .filter(
            (entry) =>
              library?.publicationStatus?.[entry.id] === true &&
              !library.manuscriptMetadata?.[entry.id]?.publishedAt,
          )
          .map((entry) => entry.id)
      : [];
  // Look up a few at a time so a long list stays within the background request quota.
  const [lookahead, setLookahead] = useState(HISTORY_CONCURRENCY);
  const history = useQueries({
    queries: historyIds.map((id, index) => ({
      queryKey: ["published-date", api.workspace, id],
      queryFn: () => api.publishedDate(id),
      staleTime: 5 * 60_000,
      enabled: index < lookahead,
      retry: 2,
      retryDelay: (attempt: number) => 2000 * (attempt + 1),
    })),
  });
  const settled = history.filter((query) => query.status !== "pending").length;
  useEffect(() => setLookahead(settled + HISTORY_CONCURRENCY), [settled]);
  const historyDates = new Map(
    historyIds.map((id, index) => [id, history[index]?.data ?? undefined]),
  );
  const visible = result
    ? result.flatMap((id) => current.filter((entry) => entry.id === id))
    : sortEntries(
        matching,
        sort,
        (id) => library?.manuscriptMetadata?.[id]?.publishedAt ?? historyDates.get(id),
      );

  const activeFilters = countActiveFilters(kind, {
    publication,
    articleType,
    workScope,
    topics: selectedTopics,
  });
  const resetFilters = () => {
    cancel();
    setPublication("all");
    setArticleType("");
    setWorkScope("all");
    setSelectedTopics([]);
  };
  const filterFields = {
    kind,
    publication,
    onPublicationChange: (next: string) => {
      cancel();
      setPublication(next);
    },
    articleType,
    onArticleTypeChange: (next: string) => {
      cancel();
      setArticleType(next);
    },
    workScope,
    onWorkScopeChange: (next: string) => {
      cancel();
      setWorkScope(next);
    },
    topics,
    selectedTopics,
    onTopicsChange: (next: string[]) => {
      cancel();
      setSelectedTopics(next);
    },
    sort,
    onSortChange: setSort,
  };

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
            task.document.sources.push(await api.readForSearch(task.id, controller.signal));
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
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6 sm:px-8 sm:py-10">
      <h1 className="text-2xl font-semibold sm:text-3xl">原稿一覧</h1>
      <p className="mt-2 text-muted-foreground">記事や本を選んで、執筆をつづけましょう。</p>
      <Tabs
        value={kind}
        onValueChange={(next) => {
          if (next !== "本" && next !== "記事") return;
          cancel();
          setKind(next);
          setSelectedTopics([]);
        }}
      >
        <div className="mt-5 mb-2 flex flex-wrap items-center gap-x-6 gap-y-4 sm:mt-8">
          <TabsList aria-label="原稿の種類">
            <TabsTrigger value="本">
              <BookOpen />本 ({books.length})
            </TabsTrigger>
            <TabsTrigger value="記事">
              <FileText />
              記事 ({articles.length})
            </TabsTrigger>
          </TabsList>
          <div className="hidden sm:contents">
            <FilterFields idPrefix="filter" {...filterFields} />
          </div>
          <form
            className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto"
            onSubmit={(event) => {
              event.preventDefault();
              void findSimilar();
            }}
          >
            <div className="relative max-sm:basis-full sm:flex-1 sm:w-80">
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
              className="max-sm:h-11 max-sm:flex-1"
              disabled={!library || !search.trim() || !current.length || !!progress}
            >
              意味検索
            </Button>
            {(progress || result) && (
              <Button
                type="button"
                variant="outline"
                className="max-sm:h-11 max-sm:flex-1"
                onClick={cancel}
              >
                {progress ? "キャンセル" : "通常の検索に戻る"}
              </Button>
            )}
            <MobileFilterDialog
              {...filterFields}
              activeCount={activeFilters}
              resultCount={visible.length}
              onReset={resetFilters}
            />
          </form>
        </div>
        <p className="mb-6 text-xs text-muted-foreground max-sm:order-last max-sm:mt-4 max-sm:mb-0 sm:ml-auto sm:max-w-md sm:text-right">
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
            <DashboardSkeleton />
          ) : visible.length === 0 ? (
            <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
              {search.trim() ||
              publication !== "all" ||
              selectedTopics.length > 0 ||
              (kind === "記事" && (articleType || workScope !== "all"))
                ? "一致する記事・本がありません。"
                : `${kind}がありません。「${kind}を作成」から執筆をはじめましょう。`}
            </p>
          ) : (
            <div className="fade-in-up grid gap-4 sm:grid-cols-2 lg:grid-cols-3 max-sm:gap-0 max-sm:overflow-hidden max-sm:rounded-xl max-sm:border max-sm:bg-background">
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
                    onPointerEnter={() => onPrefetch?.(entry.id)}
                    onFocus={() => onPrefetch?.(entry.id)}
                    className="h-auto min-w-0 flex-col items-start justify-start gap-0 rounded-xl p-6 text-left whitespace-normal hover:border-primary hover:bg-accent max-sm:grid max-sm:min-h-11 max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-3 max-sm:rounded-none max-sm:border-0 max-sm:border-b max-sm:last:border-b-0 max-sm:px-4 max-sm:py-3 max-sm:hover:bg-accent"
                  >
                    <div className="mb-6 flex w-full items-center gap-2 text-sm text-muted-foreground max-sm:contents">
                      <Icon className="size-5 text-primary max-sm:hidden" />
                      <span className="max-sm:hidden">{entry.kind}</span>
                      <div className="contents max-sm:col-start-2 max-sm:row-start-1 max-sm:flex max-sm:items-center max-sm:gap-1.5">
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
                        {library.manuscriptMetadata?.[entry.id]?.publicationName && (
                          <Badge
                            className="bg-blue-600 text-white dark:bg-blue-500"
                            title={library.manuscriptMetadata[entry.id]!.publicationName}
                          >
                            work
                          </Badge>
                        )}
                      </div>
                      <ArrowUpRight className="ml-auto size-4 max-sm:hidden" />
                    </div>
                    {entry.kind === "本" && cover && (
                      <img
                        loading="lazy"
                        src={coverUrl(entry.label, cover, png ? "cover.png" : "cover.jpeg")}
                        alt={`${entry.title}の表紙`}
                        className="mb-3 h-44 w-full rounded-md bg-muted object-contain max-sm:hidden"
                      />
                    )}
                    <h2 className="w-full break-words text-lg font-semibold max-sm:col-start-1 max-sm:row-start-1 max-sm:text-base">
                      {entry.title}
                    </h2>
                    <p className="mt-2 w-full truncate text-sm text-muted-foreground max-sm:hidden">
                      {entry.label}
                    </p>
                    {library.publicationStatus?.[entry.id] === false && (
                      <OriginBranch id={entry.id} className="max-sm:hidden" />
                    )}
                    <TopicBadges
                      topics={library.manuscriptMetadata?.[entry.id]?.topics}
                      className="max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-2"
                    />
                    <p className="mt-6 text-xs text-muted-foreground max-sm:hidden">
                      {entry.detail} · 編集する
                    </p>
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
