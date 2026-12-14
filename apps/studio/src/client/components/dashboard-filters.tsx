import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TopicFilter } from "@/components/topic-filter";
import { SORT_PRESETS, type SortPreset } from "@/lib/dashboard-sort";

const ALL = "__all__";
const publicationOptions = {
  all: "すべて",
  published: "公開済み",
  draft: "未公開",
  unknown: "公開状態不明",
};
const workScopeOptions = {
  all: "すべて",
  work: "work（Publication あり）",
  personal: "個人（Publication なし）",
};
const articleTypeOptions = { [ALL]: "すべて", tech: "tech（技術記事）", idea: "idea（アイデア）" };

type FilterFieldsProps = {
  kind: string;
  publication: string;
  onPublicationChange: (next: string) => void;
  articleType: string;
  onArticleTypeChange: (next: string) => void;
  workScope: string;
  onWorkScopeChange: (next: string) => void;
  topics: string[];
  selectedTopics: string[];
  onTopicsChange: (next: string[]) => void;
  sort: SortPreset;
  onSortChange: (next: SortPreset) => void;
  /** Keeps ids unique when the same fields are shown in the dialog as well as in the row. */
  idPrefix: string;
};

/** Publication status, article type and topics. Shared by the inline row and the mobile dialog. */
export function FilterFields({
  kind,
  publication,
  onPublicationChange,
  articleType,
  onArticleTypeChange,
  workScope,
  onWorkScopeChange,
  topics,
  selectedTopics,
  onTopicsChange,
  sort,
  onSortChange,
  idPrefix,
}: FilterFieldsProps) {
  return (
    <>
      <div className="flex items-center gap-2 text-sm">
        <Label htmlFor={`${idPrefix}-sort`}>並び順</Label>
        <Select
          value={sort}
          items={SORT_PRESETS}
          onValueChange={(value) => onSortChange(value === "published" ? "published" : "added")}
        >
          <SelectTrigger id={`${idPrefix}-sort`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(SORT_PRESETS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Label htmlFor={`${idPrefix}-publication`}>公開状態</Label>
        <Select
          value={publication}
          items={publicationOptions}
          onValueChange={(value) => onPublicationChange(value ?? "all")}
        >
          <SelectTrigger id={`${idPrefix}-publication`}>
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
          <Label htmlFor={`${idPrefix}-type`}>記事の種類（type）</Label>
          <Select
            value={articleType || ALL}
            items={articleTypeOptions}
            onValueChange={(value) => onArticleTypeChange(value === ALL ? "" : (value ?? ""))}
          >
            <SelectTrigger id={`${idPrefix}-type`}>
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
      {kind === "記事" && (
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor={`${idPrefix}-work`}>仕事（publication_name）</Label>
          <Select
            value={workScope}
            items={workScopeOptions}
            onValueChange={(value) => onWorkScopeChange(value ?? "all")}
          >
            <SelectTrigger id={`${idPrefix}-work`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(workScopeOptions).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <TopicFilter
        id={`${idPrefix}-topic`}
        topics={topics}
        selected={selectedTopics}
        onChange={onTopicsChange}
      />
    </>
  );
}

/**
 * Below `sm` the filters live behind one button. Changes apply to the list straight away, so the
 * dialog only needs to be closed to see the result.
 */
export function MobileFilterDialog({
  activeCount,
  resultCount,
  onReset,
  ...fields
}: Omit<FilterFieldsProps, "idPrefix"> & {
  activeCount: number;
  resultCount: number;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button type="button" variant="outline" className="h-11 flex-1 sm:hidden" />}
      >
        <SlidersHorizontal aria-hidden="true" />
        絞り込み{activeCount > 0 && ` (${activeCount})`}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>絞り込み</DialogTitle>
          <DialogDescription>設定した条件はすぐに一覧へ反映されます。</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-start gap-4">
          <FilterFields idPrefix="filter-dialog" {...fields} />
        </div>
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="outline" disabled={activeCount === 0} onClick={onReset}>
            条件をリセット
          </Button>
          <Button type="button" onClick={() => setOpen(false)}>
            {resultCount} 件を表示
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
