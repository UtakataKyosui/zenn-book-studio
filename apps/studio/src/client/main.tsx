import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DialogProvider } from "@/components/dialogs";
import { OnlineStudio } from "@/components/online-studio";
import "./index.css";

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
