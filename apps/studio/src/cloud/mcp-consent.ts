import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import type { RepositoryChoice } from "../shared/repositories.ts";

/** Where every step of the consent flow posts. */
export const consentPath = "/auth/mcp/consent";

/**
 * Policy for the pages in this module. It deliberately has no `form-action`: browsers check that
 * directive against the redirect that answers a form post, and these posts end in a redirect to
 * GitHub or to the MCP client's own callback (a loopback address or a custom scheme).
 * Without scripts, images or frames the pages need nothing else.
 */
export const consentPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

/** Scopes this server can grant, with the explanation shown on the consent page. */
export const scopeLabels: Record<string, string> = {
  "mcp:read": "原稿と執筆ガイドを読み取る",
  "mcp:write": "承認された提案を Pull Request として書き込む",
};

/** Everything that came from the client or from GitHub is untrusted text. */
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export type ConsentView =
  | { step: "client"; details: ConsentDescription }
  | {
      step: "repo";
      details: ConsentDescription;
      login: string;
      repositories: RepositoryChoice[];
      installUrl: string | null;
      /** More repositories than are listed. */
      truncated: boolean;
    }
  | {
      step: "branch";
      details: ConsentDescription;
      login: string;
      repo: string;
      defaultBranch: string;
      branches: string[];
      /** More branches than are listed. */
      truncated: boolean;
    };

const styles = `
:root{color-scheme:light dark;--fg:#1f2328;--bg:#fff;--muted:#59636e;--line:#d1d9e0;--accent:#0969da}
@media(prefers-color-scheme:dark){:root{--fg:#f0f6fc;--bg:#0d1117;--muted:#9198a1;--line:#3d444d;--accent:#4493f8}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif}
main{max-width:34rem;margin:0 auto;padding:1.5rem 1rem 3rem}
h1{font-size:1.25rem;margin:0 0 1rem}
dl{margin:0 0 1rem;border:1px solid var(--line);border-radius:.5rem;padding:.75rem 1rem}
dt{color:var(--muted);font-size:.8125rem}
dd{margin:0 0 .5rem;overflow-wrap:anywhere}
dd:last-child{margin-bottom:0}
.warn{border:1px solid #bf8700;border-radius:.5rem;padding:.5rem .75rem;margin:0 0 1rem}
fieldset{border:1px solid var(--line);border-radius:.5rem;margin:0 0 1rem;padding:.5rem 1rem}
label{display:block;padding:.4rem 0;overflow-wrap:anywhere}
small,.note{color:var(--muted)}
select{width:100%;padding:.5rem;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:.375rem}
.actions{display:flex;gap:.75rem;margin-top:1rem}
button{font:inherit;padding:.5rem 1.25rem;border-radius:.375rem;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}
button[value=approve]{background:var(--accent);border-color:var(--accent);color:#fff}
a{color:var(--accent)}
`;

function layout(title: string, body: string) {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${styles}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

function clientBlock(details: ConsentDescription) {
  const publisher = details.clientDomain
    ? `<dd><strong>${escapeHtml(details.clientDomain)}</strong></dd>`
    : "<dd>このアプリは自分で登録したもので、名前は確認されていません</dd>";
  const scopes = details.scope.length
    ? details.scope
        .map((scope) =>
          scopeLabels[scope]
            ? `<li>${escapeHtml(scopeLabels[scope])}（${escapeHtml(scope)}）</li>`
            : `<li>${escapeHtml(scope)}（未対応のため付与されません）</li>`,
        )
        .join("")
    : Object.entries(scopeLabels)
        .map(([scope, label]) => `<li>${escapeHtml(label)}（${escapeHtml(scope)}）</li>`)
        .join("");
  return `<dl>
<dt>アプリ</dt><dd>${escapeHtml(details.clientName)}</dd>
<dt>公開元</dt>${publisher}
<dt>認可の結果を送る先</dt><dd>${escapeHtml(details.redirectHost)}</dd>
<dt>許可する操作</dt><dd><ul>${scopes}</ul></dd>
</dl>
${
  details.redirectIsLoopback
    ? '<p class="warn"><strong>このパソコン上のアプリに権限を渡します。</strong>いまそのアプリからログインを始めた場合だけ続けてください。</p>'
    : ""
}`;
}

function hidden(step: string, handle: string) {
  return `<input type="hidden" name="step" value="${escapeHtml(step)}">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">`;
}

function buttons(approve: string | null) {
  return `<div class="actions">${
    approve ? `<button name="decision" value="approve">${escapeHtml(approve)}</button>` : ""
  }<button name="decision" value="deny" formnovalidate>拒否</button></div>`;
}

/** The page for one step of the consent flow. `handle` is the transaction handle of that step. */
export function consentPage(view: ConsentView, handle: string) {
  const { details } = view;
  if (view.step === "client")
    return layout(
      "Zenn Book Studio への接続",
      `<h1>${escapeHtml(details.clientName)} が Zenn Book Studio への接続を求めています</h1>
${clientBlock(details)}
<p class="note">許可すると、GitHub でログインします。そのあとで、使うリポジトリとブランチを選びます。</p>
<form method="post" action="${consentPath}">
${hidden("client", handle)}
${buttons("GitHub でログインして続ける")}
</form>`,
    );
  if (view.step === "repo") {
    const repositories = view.repositories.length
      ? `<fieldset><legend>リポジトリ</legend>${view.repositories
          .map(
            (repo) =>
              `<label><input type="radio" name="repo" value="${escapeHtml(repo.fullName)}" required> ${escapeHtml(repo.fullName)}${
                repo.private ? " <small>(private)</small>" : ""
              }${repo.description ? `<br><small>${escapeHtml(repo.description)}</small>` : ""}</label>`,
          )
          .join("")}</fieldset>${
          view.truncated ? '<p class="note">最近更新した順に先頭だけを表示しています。</p>' : ""
        }`
      : `<p class="warn">GitHub App を入れた、書き込めるリポジトリがありません。${
          view.installUrl
            ? `<a href="${escapeHtml(view.installUrl)}" rel="noopener noreferrer">GitHub App をインストール</a>してから、もう一度接続してください。`
            : "GitHub App をインストールしてから、もう一度接続してください。"
        }</p>`;
    return layout(
      "リポジトリを選ぶ",
      `<h1>使うリポジトリを選ぶ</h1>
<p class="note">${escapeHtml(view.login)} として GitHub にログインしました。${escapeHtml(details.clientName)} は、ここで選んだリポジトリだけを扱えます。</p>
<form method="post" action="${consentPath}">
${hidden("repo", handle)}
${repositories}
${buttons(view.repositories.length ? "次へ" : null)}
</form>`,
    );
  }
  return layout(
    "ブランチを選ぶ",
    `<h1>元にするブランチを選ぶ</h1>
<p class="note"><strong>${escapeHtml(view.repo)}</strong> を選びました。${escapeHtml(details.clientName)} はこのブランチの内容を読み、ここから新しいブランチと Pull Request を作ります。選んだブランチと既定のブランチには、直接書き込みません。</p>
<form method="post" action="${consentPath}">
${hidden("branch", handle)}
<label>ブランチ
<select name="branch" required>${view.branches
      .map(
        (name) =>
          `<option value="${escapeHtml(name)}"${name === view.defaultBranch ? " selected" : ""}>${escapeHtml(name)}${
            name === view.defaultBranch ? "（既定）" : ""
          }</option>`,
      )
      .join("")}</select></label>${
      view.truncated ? '<p class="note">ブランチが多いため、先頭だけを表示しています。</p>' : ""
    }
${buttons("許可する")}
</form>`,
  );
}

/** A page for a request that cannot continue. `message` is shown as plain text. */
export function errorPage(message: string) {
  return layout(
    "接続できません",
    `<h1>接続できません</h1>
<p>${escapeHtml(message)}</p>
<p class="note">このページを閉じて、アプリからもう一度接続してください。</p>`,
  );
}
