import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { validRepository } from "../../shared/repository-branches";

export function BranchPicker({
  repo,
  value,
  onChange,
  disabled,
  label = "使用するリモートブランチ",
}: {
  repo: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  label?: string;
}) {
  // Wait until typing pauses so partial names do not each hit the GitHub API.
  const [settled, setSettled] = useState(repo);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(repo), 500);
    return () => clearTimeout(timer);
  }, [repo]);
  const query = useInfiniteQuery({
    queryKey: ["branches", settled],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.branches(settled, pageParam),
    getNextPageParam: (last) => last.nextPage ?? undefined,
    enabled: validRepository(settled) && settled === repo,
  });
  const branches = [...new Set(query.data?.pages.flatMap((page) => page.branches) ?? [])];
  return (
    <div className="grid gap-2">
      <Label htmlFor="remote-branch">{label}</Label>
      <select
        id="remote-branch"
        className="native-select"
        value={value}
        disabled={disabled || !validRepository(repo)}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">デフォルトブランチ</option>
        {value && !branches.includes(value) && <option value={value}>{value}</option>}
        {branches.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {query.isFetching && (
        <p role="status" className="text-sm">
          リモートブランチを読み込み中…
        </p>
      )}
      {query.error && (
        <p role="alert" className="text-sm">
          {query.error.message} ブランチ名を直接入力することもできます。
        </p>
      )}
      <div className="flex gap-2">
        {query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            disabled={disabled || query.isFetching}
            onClick={() => query.fetchNextPage()}
          >
            ブランチをさらに読み込む
          </Button>
        )}
        {validRepository(repo) && (
          <Button
            type="button"
            variant="ghost"
            disabled={disabled || query.isFetching}
            onClick={() => query.refetch()}
          >
            ブランチ一覧を更新
          </Button>
        )}
      </div>
      <Label htmlFor="branch">{label}の名前を直接入力（空欄ならデフォルト）</Label>
      <Input
        id="branch"
        name="branch"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
