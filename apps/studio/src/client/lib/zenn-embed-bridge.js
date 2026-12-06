// Runs inside the preview document. Its CSP permits only this script, while the nested
// Zenn frames retain their origin so they can fetch metadata from their own API.
window.addEventListener("message", (event) => {
  const origin = "https://embed.zenn.studio";
  if (event.origin !== origin || typeof event.data !== "string") return;

  let message;
  try {
    message = JSON.parse(event.data);
  } catch {
    return;
  }
  const id = message?.data?.id;
  if (typeof id !== "string") return;
  const frame = document.getElementById(id);
  if (!(frame instanceof HTMLIFrameElement) || frame.contentWindow !== event.source) return;

  if (message.type === "ready") {
    frame.contentWindow.postMessage(
      JSON.stringify({
        type: "rendering",
        data: { src: frame.dataset.content, theme: "light" },
      }),
      origin,
    );
  } else if (
    message.type === "resize" &&
    Number.isFinite(message.data.height) &&
    message.data.height > 0
  ) {
    frame.height = String(Math.min(message.data.height, 20000));
  }
});
