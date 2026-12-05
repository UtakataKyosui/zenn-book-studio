import katex from "katex";
import { EmbedKatex } from "zenn-embed-elements/lib/classes/katex.js";

// The official element uses the frame's KaTeX global before trying its CDN.
Object.assign(window, { katex });
customElements.define("embed-katex", EmbedKatex);
