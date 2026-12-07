import { expect, test } from "vite-plus/test";
import {
  applyDesignForm,
  emptyDesignForm,
  inheritedValue,
  readDesignForm,
  validateDesignForm,
} from "../../src/client/lib/print-design.ts";

const form = (patch: Partial<typeof emptyDesignForm>) => ({ ...emptyDesignForm, ...patch });

test("print.yamlのdesignからフォームの値を読む", () => {
  expect(
    readDesignForm(
      "size: B5\ndesign:\n  theme: compact\n  margin:\n    x: 15mm\n  fontSize: 8.5pt\n",
    ),
  ).toEqual(form({ theme: "compact", marginX: "15mm", fontSize: "8.5pt" }));
  expect(readDesignForm("size: [")).toEqual(emptyDesignForm);
  expect(readDesignForm("")).toEqual(emptyDesignForm);
});

test("designだけを書き換え、他のキー・コメント・フォームで変えていないdesignキーを保つ", () => {
  const source =
    "# 判型\nsize: B5 # 本文\ntitle: 本\ndesign:\n  # 見出し\n  headings:\n    h1: 20pt\n  fontSize: 9pt\ncolophon: |\n  発行元\n";
  const next = applyDesignForm(source, {
    ...readDesignForm(source),
    theme: "readable",
    marginX: "16mm",
    fontSize: "",
    accentColor: "#336699",
  });
  expect(next).toContain("# 判型\nsize: B5 # 本文\ntitle: 本\n");
  expect(next).toContain("# 見出し");
  expect(next).toContain("headings:\n    h1: 20pt");
  expect(next).toContain("colophon: |\n  発行元\n");
  expect(next).not.toContain("fontSize");
  expect(readDesignForm(next)).toEqual(
    form({ theme: "readable", marginX: "16mm", accentColor: "#336699", h1: "20pt" }),
  );
});

test("designを足す・全部消すとキーごと取り除く", () => {
  const added = applyDesignForm("size: A5\n", form({ leading: "1.1em", marginY: "22mm" }));
  expect(added).toBe("size: A5\ndesign:\n  margin:\n    y: 22mm\n  leading: 1.1em\n");
  expect(applyDesignForm(added, emptyDesignForm)).toBe("size: A5\n");
  expect(applyDesignForm("", form({ theme: "default" }))).toBe("design:\n  theme: default\n");
  expect(applyDesignForm("size: B5\ndesign:\n", form({ theme: "default" }))).toContain(
    "theme: default",
  );
});

test("coreと同じ規則で入力を検証する", () => {
  expect(validateDesignForm(emptyDesignForm)).toEqual({});
  const errors = validateDesignForm(
    form({ theme: "fancy", marginX: "18", fontSize: "9px", leading: "0.9em", accentColor: "red" }),
  );
  expect(Object.keys(errors).sort()).toEqual(["accentColor", "fontSize", "marginX", "theme"]);
  expect(() => applyDesignForm("size: B5\n", form({ fontSize: "9px" }))).toThrow();
  expect(() => applyDesignForm("size: [", form({ theme: "compact" }))).toThrow();
});

test("真偽値・選択肢・入れ子の項目を型どおりに読み書きする", () => {
  const source =
    "design:\n  pageNumbering: 1\n  runningHead: true\n  code:\n    lineNumbers: false\n";
  const read = readDesignForm(source);
  expect(read).toEqual(form({ pageNumbering: "1", runningHead: "true", codeLineNumbers: "false" }));
  const next = applyDesignForm(source, {
    ...read,
    runningHead: "false",
    codeLineNumbers: "",
    chapterStyle: "band",
    pageNumbering: "1 / 1",
    codeFontSize: "8pt",
  });
  expect(next).toContain("runningHead: false");
  expect(next).not.toContain('runningHead: "false"');
  expect(next).toContain("chapterStyle: band");
  expect(next).toContain("pageNumbering: 1 / 1");
  expect(next).toContain("code:\n    fontSize: 8pt");
  expect(next).not.toContain("lineNumbers");
  expect(applyDesignForm(next, { ...readDesignForm(next), codeFontSize: "" })).not.toContain(
    "code:",
  );
  expect(applyDesignForm("", form({ pageNumbering: "1" }))).toBe('design:\n  pageNumbering: "1"\n');
});

test("新しい項目も検証し、空欄の値はプリセットか既定値を示す", () => {
  const errors = validateDesignForm(
    form({ chapterStyle: "fancy", runningHead: "yes", linkColor: "blue", codeFontSize: "8px" }),
  );
  expect(Object.keys(errors).sort()).toEqual([
    "chapterStyle",
    "codeFontSize",
    "linkColor",
    "runningHead",
  ]);
  expect(inheritedValue("", "fontSize")).toBe("9pt");
  expect(inheritedValue("compact", "fontSize")).toBe("8.5pt");
  expect(inheritedValue("technical", "chapterStyle")).toBe("band");
  expect(inheritedValue("technical", "codeLineNumbers")).toBe("true");
  expect(inheritedValue("", "runningHead")).toBe("false");
  expect(inheritedValue("", "accentColor")).toBeUndefined();
  expect(inheritedValue("", "theme")).toBeUndefined();
});
