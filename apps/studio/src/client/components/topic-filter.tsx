import { useRef } from "react";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
} from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";

/** Topic filter: type to narrow the candidates, pick several, and remove each from its chip. */
export function TopicFilter({
  topics,
  selected,
  onChange,
  id = "filter-topic",
}: {
  topics: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  id?: string;
}) {
  const anchor = useRef<HTMLDivElement | null>(null);
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2 text-sm">
      <Label htmlFor={id} className="shrink-0">
        トピック
      </Label>
      <Combobox multiple autoHighlight items={topics} value={selected} onValueChange={onChange}>
        <ComboboxChips ref={anchor} className="w-72 max-w-full">
          <ComboboxValue>
            {(value: string[]) => (
              <>
                {value.map((topic) => (
                  <ComboboxChip key={topic} removeLabel={`トピック ${topic} を外す`}>
                    {topic}
                  </ComboboxChip>
                ))}
                <ComboboxChipsInput id={id} placeholder={value.length ? "" : "入力して絞り込み"} />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>該当するトピックがありません。</ComboboxEmpty>
          <ComboboxList>
            {(topic: string) => (
              <ComboboxItem key={topic} value={topic}>
                {topic}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
}
