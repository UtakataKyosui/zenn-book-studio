import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BookOpen, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { RepositoryChoice } from "../../shared/repositories";

interface Page {
  repositories: RepositoryChoice[];
  nextPage: number | null;
}
export function RepositoryPicker({
  value,
  onChange,
  disabled,
  local,
}: {
  value: string;
  onChange: (repo: string) => void;
  disabled: boolean;
  local: boolean;
}) {
  const [search, setSearch] = useState("");
  const query = useInfiniteQuery({
    queryKey: ["repositories", local],
    initialPageParam: 1,
    queryFn: async ({ pageParam }): Promise<Page> => {
      const response = await fetch("/api/repositories?page=" + pageParam);
      if (!response.ok) throw Error(await response.text());
      return response.json();
    },
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const repositories = query.data?.pages.flatMap((page) => page.repositories) ?? [];
  const filtered = repositories.filter((repo) =>
    repo.fullName.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="grid min-w-0 gap-3">
      <Label htmlFor="repository-search">リポジトリを検索</Label>
      <Input
        id="repository-search"
        placeholder="リポジトリ名で絞り込む"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        disabled={disabled}
      />
      <p className="text-sm text-muted-foreground">
        Zennの記事を管理しているリポジトリを選んでください。書き込み可能なリポジトリを更新順に表示します。
      </p>
      {query.isPending && <p role="status">リポジトリを読み込み中…</p>}
      {query.error && (
        <div role="alert" className="grid gap-2 text-sm">
          <p>{query.error.message}</p>
          {local && (
            <p>
              GitHub CLIをインストールし、ターミナルで <code>gh auth login</code>{" "}
              を実行してください。
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={disabled || query.isFetching}
            onClick={() => void query.refetch()}
          >
            再読み込み
          </Button>
        </div>
      )}
      <div className="repository-list" role="group" aria-label="GitHubリポジトリ">
        {filtered.map((repo) => (
          <button
            type="button"
            key={repo.fullName}
            aria-pressed={value === repo.fullName}
            disabled={disabled}
            onClick={() => onChange(repo.fullName)}
            className="repository-choice"
          >
            <BookOpen className="size-5 shrink-0" />
            <span className="min-w-0">
              <span className="block break-all font-medium">{repo.fullName}</span>
              {repo.description && (
                <span className="mt-1 block text-sm text-muted-foreground">{repo.description}</span>
              )}
            </span>
            {repo.private && (
              <LockKeyhole className="ml-auto size-4 shrink-0" aria-label="非公開" />
            )}
          </button>
        ))}
      </div>
      {!query.isPending && !query.error && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">
          一致するリポジトリがありません。さらに読み込むか、下に名前を入力してください。
        </p>
      )}
      {query.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled || query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "読み込み中…" : "さらに読み込む"}
        </Button>
      )}
    </div>
  );
}
