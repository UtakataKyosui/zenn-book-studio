import { FileText, Settings } from "lucide-react";
import { cn } from "cn";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

interface Props {
  /** The files of one book, or the articles. */
  files: string[];
  bookTitles: Record<string, string>;
  /** Titles from front matter, by file id, where known. */
  titles?: Record<string, string>;
  active: string;
  disabled: boolean;
  onSelect: (id: string) => void;
  chapterAccess?: { free: boolean | null; onToggle: () => void };
  /** Gives a book's chapters a right-click menu that includes changing the chapter's ID. */
  onRenameChapter?: () => void;
}

function label(id: string, titles: Record<string, string>) {
  if (id.endsWith("/config.yaml")) return "本の設定（config.yaml）";
  if (id.endsWith("/print.yaml")) return "紙の本の設定（print.yaml）";
  return titles[id] || id.split("/").pop()!.replace(/\.md$/, "");
}

/** The open book's files, or the article list: the sidebar's main navigation, always expanded. */
export function FileTree({
  files,
  titles = {},
  active,
  disabled,
  onSelect,
  chapterAccess,
  onRenameChapter,
}: Props) {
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
              const row = (
                <>
                  <button
                    type="button"
                    data-id={id}
                    title={id}
                    disabled={disabled}
                    aria-current={id === active ? "page" : undefined}
                    onClick={() => onSelect(id)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                      id === active && "file-active bg-accent font-medium text-accent-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 truncate">{name}</span>
                  </button>
                  {id === active && chapterAccess && (
                    <Button
                      type="button"
                      size="sm"
                      variant={chapterAccess.free ? "secondary" : "outline"}
                      aria-label="章を無料公開"
                      aria-pressed={chapterAccess.free ?? false}
                      title={
                        chapterAccess.free === null
                          ? "チャプターのYAMLヘッダーを確認してください"
                          : "有料の本の無料公開設定"
                      }
                      disabled={disabled || chapterAccess.free === null}
                      onClick={chapterAccess.onToggle}
                      className="shrink-0"
                    >
                      {chapterAccess.free === null
                        ? "設定不可"
                        : chapterAccess.free
                          ? "無料公開"
                          : "有料"}
                    </Button>
                  )}
                </>
              );
              if (!(onRenameChapter && id.endsWith(".md")))
                return (
                  <li key={id} className="flex items-center gap-1">
                    {row}
                  </li>
                );
              return (
                <ContextMenu
                  key={id}
                  onOpenChange={(open) => {
                    // A chapter's menu acts on the open chapter, so a right-click opens it first.
                    if (open && id !== active && !disabled) onSelect(id);
                  }}
                >
                  <ContextMenuTrigger render={<li className="flex items-center gap-1" />}>
                    {row}
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-52">
                    <ContextMenuGroup>
                      <ContextMenuLabel>{name}</ContextMenuLabel>
                    </ContextMenuGroup>
                    <ContextMenuSeparator />
                    <ContextMenuRadioGroup
                      value={
                        id !== active || !chapterAccess || chapterAccess.free === null
                          ? ""
                          : chapterAccess.free
                            ? "free"
                            : "paid"
                      }
                      onValueChange={(value) => {
                        if (chapterAccess && (value === "free") !== chapterAccess.free)
                          chapterAccess.onToggle();
                      }}
                    >
                      <ContextMenuRadioItem
                        closeOnClick
                        value="paid"
                        disabled={disabled || id !== active || chapterAccess?.free == null}
                      >
                        有料
                      </ContextMenuRadioItem>
                      <ContextMenuRadioItem
                        closeOnClick
                        value="free"
                        disabled={disabled || id !== active || chapterAccess?.free == null}
                      >
                        無料公開
                      </ContextMenuRadioItem>
                    </ContextMenuRadioGroup>
                    <ContextMenuSeparator />
                    <ContextMenuItem disabled={disabled || id !== active} onClick={onRenameChapter}>
                      章のIDを変更
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
          </ul>
        )}
      </nav>
    </ScrollArea>
  );
}
