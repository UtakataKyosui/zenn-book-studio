import { BookOpen, ChevronRight, FileText, Newspaper, Settings } from "lucide-react";
import { cn } from "cn";
import { ScrollArea } from "@/components/ui/scroll-area";

interface Props {
  files: string[];
  active: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}

function groups(files: string[]) {
  const result = new Map<string, string[]>();
  for (const id of files) {
    const key = id.startsWith("articles/") ? "記事" : "本: " + id.split("/")[1];
    result.set(key, [...(result.get(key) ?? []), id]);
  }
  return [...result];
}

export function FileTree({ files, active, disabled, onSelect }: Props) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <nav aria-label="原稿" className="grid gap-2 pr-2">
        {files.length === 0 && <p className="text-sm text-muted-foreground">原稿がありません。</p>}
        {groups(files).map(([group, ids]) => (
          <details key={group} className="manuscript-group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-3 text-sm font-medium hover:bg-accent">
              <ChevronRight className="group-chevron size-3.5 shrink-0" />
              {group === "記事" ? (
                <Newspaper className="size-3.5" />
              ) : (
                <BookOpen className="size-3.5" />
              )}
              <span className="min-w-0 truncate" title={group}>
                {group}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">{ids.length}</span>
              {ids.includes(active) && <span className="text-xs text-primary">選択中</span>}
            </summary>
            <div className="grid gap-1 pb-2 pl-3">
              {ids.map((id) => {
                const name = id.split("/").pop()!;
                const Icon = name.endsWith(".yaml") ? Settings : FileText;
                return (
                  <button
                    key={id}
                    type="button"
                    data-id={id}
                    title={id}
                    disabled={disabled}
                    aria-current={id === active ? "page" : undefined}
                    onClick={() => onSelect(id)}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-2.5 text-left text-sm hover:bg-accent disabled:opacity-60",
                      id === active && "file-active bg-accent font-medium text-accent-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          </details>
        ))}
      </nav>
    </ScrollArea>
  );
}
