import { Alert } from "@/components/ui/alert";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BookOpen, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SupportContact } from "@/components/support-contact";
import { api } from "@/lib/api";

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
    queryFn: ({ pageParam }) => api.repositories(pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
  });
  const repositories = query.data?.pages.flatMap((page) => page.repositories) ?? [];
  const installUrl = query.data?.pages[0]?.installUrl;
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
        {installUrl && "GitHub Appをインストールしたリポジトリだけが表示されます。"}
      </p>
      {installUrl && (
        <a href={installUrl} className="text-sm underline underline-offset-4">
          GitHub Appのインストール先リポジトリを選ぶ・変更する
        </a>
      )}
      {query.isPending && <p role="status">リポジトリを読み込み中…</p>}
      {query.error && (
        <Alert variant="destructive" className="grid gap-2 text-sm">
          <p>{query.error.message}</p>
          <SupportContact />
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
        </Alert>
      )}
      <div className="repository-list" role="group" aria-label="GitHubリポジトリ">
        {filtered.map((repo) => (
          <Button
            type="button"
            variant="outline"
            key={repo.fullName}
            aria-pressed={value === repo.fullName}
            disabled={disabled}
            onClick={() => onChange(repo.fullName)}
            className="h-auto items-start justify-start gap-3 p-4 text-left whitespace-normal aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:shadow-[inset_3px_0_var(--primary)]"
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
          </Button>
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
