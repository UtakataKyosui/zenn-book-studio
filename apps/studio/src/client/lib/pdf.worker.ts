import { createTypstCompiler, CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler";
import { loadFonts } from "@myriaddreamin/typst.ts/options.init";

export interface PdfInput {
  source: string;
  images: Record<string, string>;
}

// A fresh worker per job avoids carrying manuscript/image caches across books or users.
self.onmessage = async (event: MessageEvent<PdfInput>) => {
  try {
    const assets = self.location.origin + "/vendor/typst/v0.7.0-noto2.003/";
    const compiler = createTypstCompiler();
    await compiler.init({
      getModule: async () => {
        const parts = await Promise.all(
          [0, 1].map(async (i) => {
            const response = await fetch(assets + "compiler." + i + ".bin");
            if (!response.ok) throw Error("組版エンジンを取得できませんでした");
            return new Uint8Array(await response.arrayBuffer());
          }),
        );
        const bytes = new Uint8Array(parts[0].length + parts[1].length);
        bytes.set(parts[0]);
        bytes.set(parts[1], parts[0].length);
        return bytes;
      },
      beforeBuild: [
        loadFonts([assets + "NotoSerifJP-Regular.otf", assets + "NotoSerifJP-Bold.otf"], {
          assets: false,
        }),
      ],
    });
    for (const [path, content] of Object.entries(event.data.images)) {
      if (!/^\/images\/\d+\.(png|jpe?g|gif|webp)$/i.test(path))
        throw Error("画像のパスが正しくありません");
      compiler.mapShadow(
        path,
        Uint8Array.from(atob(content), (c) => c.charCodeAt(0)),
      );
    }
    compiler.addSource("/main.typ", event.data.source);
    const compiled = await compiler.compile({
      mainFilePath: "/main.typ",
      format: CompileFormatEnum.pdf,
      diagnostics: "full",
    });
    if (!compiled.result)
      throw Error(
        compiled.diagnostics?.map((d) => d.message).join(" / ") || "PDFを生成できませんでした",
      );
    const pdf = new Uint8Array(compiled.result);
    self.postMessage({ pdf }, { transfer: [pdf.buffer] });
  } catch (cause) {
    self.postMessage({ error: cause instanceof Error ? cause.message : String(cause) });
  }
};
