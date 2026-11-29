import { BookOpen, FileText, ArrowUpRight, Search } from "lucide-react";
import { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import type { LibraryIndex } from "@/lib/api";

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
  const [search, setSearch] = useState("");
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
      label: id,
      detail: "Markdown",
      kind: "記事",
    })),
  ];
  const current = entries.filter((entry) => entry.kind === kind);
  const visible = current.filter((entry) => matches(`${entry.title} ${entry.label}`));
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:px-8">
      <p className="eyebrow">YOUR LIBRARY</p>
      <h2 className="mt-2 text-3xl font-semibold">Dashboard</h2>
      <p className="mt-3 text-muted-foreground">記事や本を選んで、執筆をつづけましょう。</p>
      <Tabs value={kind} onValueChange={setKind}>
        <div className="my-8 flex flex-wrap items-center justify-between gap-4">
          <TabsList aria-label="原稿の種類">
            <TabsTrigger value="本">
              <BookOpen />本 ({books.length})
            </TabsTrigger>
            <TabsTrigger value="記事">
              <FileText />
              記事 ({articles.length})
            </TabsTrigger>
          </TabsList>
          <div className="relative w-full sm:w-80">
            <Search
              className="absolute left-3 top-3 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="記事・本を検索"
              placeholder="タイトル・ファイル名で検索"
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <TabsContent key={kind} value={kind}>
          {!library ? (
            <p role="status">原稿を読み込み中…</p>
          ) : visible.length === 0 ? (
            <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
              {search.trim()
                ? "一致する記事・本がありません。"
                : `${kind}がありません。「${kind}を作成」から執筆をはじめましょう。`}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((entry) => {
                const Icon = entry.kind === "本" ? BookOpen : FileText;
                return (
                  <button
                    key={entry.id}
                    data-dashboard-id={entry.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => onSelect(entry.id)}
                    className="group flex min-w-0 flex-col items-start rounded-xl border bg-background p-6 text-left transition-colors hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
                  >
                    <div className="mb-6 flex w-full items-center gap-2 text-sm text-muted-foreground">
                      <Icon className="size-5 text-primary" />
                      {entry.kind}
                      <ArrowUpRight className="ml-auto size-4" />
                    </div>
                    <h3 className="w-full break-words text-lg font-semibold">{entry.title}</h3>
                    <p className="mt-2 w-full truncate text-sm text-muted-foreground">
                      {entry.label}
                    </p>
                    <p className="mt-6 text-xs text-muted-foreground">{entry.detail} · 編集する</p>
                  </button>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </main>
  );
}
