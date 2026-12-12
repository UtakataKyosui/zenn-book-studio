import "./lib/zod-config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DialogProvider } from "@/components/dialogs";
import { OnlineStudio } from "@/components/online-studio";
import { watchInstallPrompt } from "@/lib/pwa-install";
import "./index.css";

watchInstallPrompt();

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <DialogProvider>
        <OnlineStudio />
      </DialogProvider>
    </QueryClientProvider>
  </StrictMode>,
);

// Not in dev: Vite serves modules that change on every edit, and there is no /sw.js.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Absolute URL and scope: the document's base element points at /manuscripts/.
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
    console.warn("Service Workerを登録できませんでした", error);
  });
}
