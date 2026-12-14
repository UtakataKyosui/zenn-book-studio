import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RepositorySettings } from "@/components/repository-settings";
import { SettingsPage } from "@/components/settings-page";
import { SupportContact } from "@/components/support-contact";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { StudioMark } from "@/components/studio-mark";
import { Welcome } from "@/components/welcome";
import type { PreviewLayout } from "@/components/live-zenn-preview";
import { Studio } from "@/studio";
import { api, workspaceApi, type Session } from "@/lib/api";
import { WorkspaceApi } from "@/lib/workspace-api";
import { workspaceId } from "../../shared/workspace";
import { navigate, useRoute } from "@/lib/route";
import { cachedSession, libraryScope, storeSession } from "@/lib/offline-cache";
import { pullSettings, startSettingsSync } from "@/lib/settings-sync";
import {
  previewLayout as storedPreviewLayout,
  setPreviewLayout as storePreviewLayout,
  setSettingsOwner,
  type SettingsOwner,
} from "@/lib/writing-settings";

/** The screen's frame, drawn while the first answer from the server is on its way. */
function AppSkeleton() {
  return (
    <div className="flex min-h-svh flex-col" aria-busy="true">
      <div className="loading-bar" data-active="true" aria-hidden="true" />
      <div className="session-bar flex items-center gap-3 border-b px-5 py-4">
        <StudioMark />
        <div className="grid gap-1.5">
          <div className="skeleton h-2.5 w-28" />
          <div className="skeleton h-4 w-24" />
        </div>
      </div>
      <p role="status" className="sr-only">
        読み込み中…
      </p>
      <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <div key={n} className="grid gap-3 rounded-xl border p-6">
            <div className="skeleton h-4 w-1/3" />
            <div className="skeleton h-6 w-4/5" />
            <div className="skeleton h-4 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Marks a settings entry the app pushed, so closing it can go back to the screen behind. */
const settingsState = { studio: "settings" };

export function OnlineStudio() {
  // The last session this browser saw draws the screen at once; the server's answer replaces it.
  const session = useQuery({
    queryKey: ["session"],
    queryFn: async ({ client, queryKey }) => {
      // A reconnect must not replace the mounted editor, even if another tab switched branches.
      // Placeholder data from localStorage is not a confirmed session.
      const previous = client.getQueryData<Session | null>(queryKey);
      const current = await api.session();
      if (
        previous !== undefined &&
        (previous === null || previous.repo) &&
        (previous?.online !== current?.online ||
          previous?.userId !== current?.userId ||
          (previous && current && workspaceId(previous) !== workspaceId(current)))
      ) {
        throw Error("ログイン状態または保存先が変わりました。元の状態に戻して再試行してください。");
      }
      storeSession(current);
      return current;
    },
    retry: false,
    placeholderData: cachedSession,
  });
  const queryClient = useQueryClient();
  const selection = session.data ? workspaceId(session.data) : undefined;
  const editorApi = useMemo(() => workspaceApi(selection), [selection]);
  // A cached session may draw the dashboard, but cannot select an account's writing settings.
  const owner: SettingsOwner =
    session.isPlaceholderData || session.data === undefined
      ? "guest"
      : !session.data?.online || session.data.local
        ? "local"
        : session.data.login
          ? (session.data.userId ?? `legacy:${session.data.login}`)
          : "guest";
  const [activeOwner, setActiveOwner] = useState<SettingsOwner>();
  const [previewLayout, setPreviewLayout] = useState<PreviewLayout>("modal");
  useLayoutEffect(() => {
    setSettingsOwner(owner);
    setActiveOwner(owner);
    setPreviewLayout(storedPreviewLayout());
    return () => setSettingsOwner("guest");
  }, [owner]);
  const syncedUserId = typeof owner === "number" && owner === activeOwner ? owner : null;
  const settingsSyncKey = ["settings-sync", syncedUserId];
  const settingsSync = useQuery({
    queryKey: settingsSyncKey,
    enabled: syncedUserId !== null,
    queryFn: async () => {
      if (syncedUserId === null) return false;
      await pullSettings(syncedUserId);
      return true;
    },
    staleTime: Infinity,
  });
  const syncing = settingsSync.isSuccess;
  useEffect(
    () => (syncing && syncedUserId !== null ? startSettingsSync(syncedUserId) : undefined),
    [syncing, syncedUserId],
  );
  const settingsOpen = useRoute().page === "settings";
  const setSettingsOpen = (open: boolean) => {
    if (open) navigate({ page: "settings" }, { state: settingsState, transition: true });
    else if (history.state?.studio === settingsState.studio) history.back();
    else navigate({ page: "dashboard" }, { replace: true });
  };
  const [resetting, setResetting] = useState(false);
  // The server's settings are written to the browser when they arrive; show what they set.
  const [syncedAt, setSyncedAt] = useState(settingsSync.dataUpdatedAt);
  if (syncedAt !== settingsSync.dataUpdatedAt) {
    setSyncedAt(settingsSync.dataUpdatedAt);
    setPreviewLayout(storedPreviewLayout());
  }
  function changePreviewLayout(next: PreviewLayout) {
    setPreviewLayout(next);
    // Also sends it to the server when the settings are synced.
    storePreviewLayout(next);
  }
  async function onRepositorySelected() {
    // Unmount the old editor and its unload guard before loading the new workspace.
    setResetting(true);
    // The open manuscript belongs to the previous repository.
    navigate({ page: "dashboard" }, { replace: true });
    try {
      await queryClient.cancelQueries({ queryKey: ["library"] });
      queryClient.removeQueries({ queryKey: ["library"] });
      queryClient.removeQueries({ queryKey: ["origin-branch"] });
      queryClient.removeQueries({ queryKey: ["published-date"] });
      queryClient.removeQueries({ queryKey: ["print-presets"] });
      // Only an explicit switch may replace the confirmed workspace.
      await queryClient.resetQueries({ queryKey: ["session"] });
    } finally {
      setResetting(false);
    }
  }
  if (resetting)
    return (
      <p role="status" className="p-6">
        リポジトリを切り替え中…
      </p>
    );
  if (session.isPending) return <AppSkeleton />;
  const warning = session.error && (
    <Alert variant="destructive" className="m-3 flex w-auto flex-wrap items-center gap-2">
      <span>セッションを確認できません。{session.error.message}</span>
      <Button
        variant="outline"
        disabled={session.isFetching}
        onClick={() => void session.refetch()}
      >
        再試行
      </Button>
      <SupportContact />
    </Alert>
  );
  if (session.isLoadingError) return warning;
  const user = session.data;
  const settings =
    session.isPlaceholderData || owner !== activeOwner ? (
      <AppSkeleton />
    ) : (
      <SettingsPage
        key={owner}
        user={user}
        previewLayout={previewLayout}
        onPreviewLayoutChange={changePreviewLayout}
        settingsSync={{
          status:
            syncedUserId === null
              ? "local"
              : settingsSync.isSuccess
                ? "synced"
                : settingsSync.isError
                  ? "failed"
                  : "loading",
          revision: settingsSync.dataUpdatedAt,
          reload: async () => {
            await settingsSync.refetch();
          },
          // A save that reached the server shows the connection works, so later changes sync.
          markSynced: () => queryClient.setQueryData(settingsSyncKey, true),
        }}
        onRepositorySelected={onRepositorySelected}
        onBack={() => setSettingsOpen(false)}
      />
    );
  // Studio stays mounted behind the settings page, so the open manuscript keeps its edits.
  const studio = () => (
    <>
      {warning}
      <div className="contents" hidden={settingsOpen}>
        <WorkspaceApi.Provider value={editorApi}>
          <Studio
            key={selection}
            libraryCacheKey={libraryScope(user)}
            previewLayout={previewLayout}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </WorkspaceApi.Provider>
      </div>
      {settingsOpen && settings}
    </>
  );
  if (!user) return studio();
  if (session.error && !(user.login && user.repo)) return warning;
  if (settingsOpen && !(user.login && user.repo)) return settings;
  return (
    <>
      {!user.repo && (
        <div className="session-bar flex items-center gap-3 border-b px-5 py-3 text-sm">
          <StudioMark />
          <span>オンライン原稿スタジオ</span>
        </div>
      )}
      {!user.login ? (
        <Welcome />
      ) : !user.repo ? (
        <main className="repository-card mx-auto grid w-full max-w-xl gap-5 p-8">
          <div>
            <p className="eyebrow mb-3">WORKSPACE</p>
            <h1 className="text-2xl font-semibold">原稿リポジトリを開く</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              Zennの記事を管理するリポジトリを選んで、執筆をはじめましょう。
            </p>
          </div>
          <RepositorySettings
            local={!!user.local}
            repo={user.repo}
            branch={user.branch}
            onSelected={onRepositorySelected}
          />
        </main>
      ) : (
        studio()
      )}
    </>
  );
}
