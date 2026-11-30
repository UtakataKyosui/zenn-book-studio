import { FileText, Settings } from "lucide-react";
import { cn } from "cn";
import { ScrollArea } from "@/components/ui/scroll-area";

interface Props {
  /** The files of one book, or the articles. */
  files: string[];
  bookTitles: Record<string, string>;
  /** Titles from front matter, by file id, where known. */
  titles?: Record<string, string>;
  active: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}

function label(id: string, titles: Record<string, string>) {
  if (id.endsWith("/config.yaml")) return "本の設定（config.yaml）";
  if (id.endsWith("/print.yaml")) return "紙の本の設定（print.yaml）";
  return titles[id] || id.split("/").pop()!.replace(/\.md$/, "");
}

/** The open book's files, or the article list: the sidebar's main navigation, always expanded. */
export function FileTree({ files, titles = {}, active, disabled, onSelect }: Props) {
  // Settings first, then the manuscripts in their stored order.
  const ordered = [
    ...files.filter((id) => id.endsWith(".yaml")),
    ...files.filter((id) => !id.endsWith(".yaml")),
  ];
  return (
    <ScrollArea className="file-tree min-h-0 flex-1">
      <nav aria-label="原稿" className="pr-2">
        {ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">原稿がありません。</p>
        ) : (
          <ul className="grid gap-0.5">
            {ordered.map((id) => {
              const Icon = id.endsWith(".yaml") ? Settings : FileText;
              const name = label(id, titles);
              return (
                <li key={id}>
                  <button
                    type="button"
                    data-id={id}
                    title={id}
                    disabled={disabled}
                    aria-current={id === active ? "page" : undefined}
                    onClick={() => onSelect(id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                      id === active && "file-active bg-accent font-medium text-accent-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">{name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </ScrollArea>
  );
}
