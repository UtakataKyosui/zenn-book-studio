import {
  GetOriginBranchQueryParams,
  GetPublishedDateQueryParams,
  ListBranchesQueryParams,
  ListRepositoriesQueryParams,
  SelectRepositoryBody,
  UpdateWritingKeyBody,
} from "../../shared/api.zod.ts";
import { originBranch, originBranchId } from "../../shared/origin-branch.ts";
import { publishedDate } from "../../shared/published-date.ts";
import { repositoryChoices } from "../../shared/repositories.ts";
import {
  branchPage,
  newBranchRule,
  validBranch,
  validNewBranch,
  validRepository,
} from "../../shared/repository-branches.ts";
import { decode } from "../../shared/validate.ts";
import { invalidWritingRequest } from "../../server/generate-writing.ts";
import { writeSession } from "../auth.ts";
import { cloudflareLoginConfigured, readCloudflareLogin } from "../cloudflare-auth.ts";
import { installationRepositories, installUrl } from "../github-app.ts";
import { GithubLibrary, HttpError } from "../github.ts";
import { readWritingKey, writeWritingKey } from "../writing-keys.ts";
import { body, json, required, text } from "./common.ts";
import { openedRepository, type PrivateHandler } from "./handler.ts";

const repositoryPageSize = 100;

export const listRepositories: PrivateHandler = async (request, env, session) => {
  const url = new URL(request.url);
  const { page } = decode(
    ListRepositoriesQueryParams,
    Object.fromEntries(url.searchParams),
    () => new HttpError(400, "ページ番号が正しくありません"),
  );
  const choices = repositoryChoices(await installationRepositories(session.token));
  const start = (page - 1) * repositoryPageSize;
  return json({
    repositories: choices.slice(start, start + repositoryPageSize),
    nextPage: choices.length > start + repositoryPageSize ? page + 1 : null,
    installUrl: installUrl(env),
  });
};

export const listBranches: PrivateHandler = async (request, _env, session) => {
  const url = new URL(request.url);
  const { repo, page } = decode(
    ListBranchesQueryParams,
    Object.fromEntries(url.searchParams),
    () => new HttpError(400, "リポジトリとページ番号を確認してください"),
  );
  if (!validRepository(repo)) throw new HttpError(400, "owner/repo形式で指定してください");
  const raw = await new GithubLibrary(session.token, repo, "").api<unknown>(
    `/branches?per_page=100&page=${page}`,
  );
  try {
    return json(branchPage(raw, page));
  } catch {
    throw new HttpError(502, "GitHubのブランチ一覧の形式が正しくありません");
  }
};

const refPath = (branch: string) =>
  "/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/");

/** Creates `branch` on GitHub from the tip of `base`, refusing names outside the convention. */
async function createBranch(token: string, repo: string, branch: string, base: string) {
  if (!validNewBranch(branch)) throw new HttpError(400, newBranchRule);
  if (!validBranch(base)) throw new HttpError(400, "作成元のブランチ名を確認してください");
  const github = new GithubLibrary(token, repo, "");
  const exists = await github.api(refPath(branch)).then(
    () => true,
    (error: unknown) => {
      if (error instanceof HttpError && error.status === 404) return false;
      throw error;
    },
  );
  if (exists) throw new HttpError(409, "同じ名前のブランチがあります。別の名前にしてください");
  const from = await github.api<{ object: { sha: string } }>(refPath(base));
  await github.api("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: from.object.sha });
}

export const selectRepository: PrivateHandler = async (request, env, session) => {
  const data = decode(
    SelectRepositoryBody,
    await body(request),
    () => new HttpError(400, "リポジトリが必要です"),
  );
  const repo = required(data.repo, "リポジトリ");
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo))
    throw new HttpError(400, "owner/repo形式で指定してください");
  const installed = await installationRepositories(session.token);
  if (!installed.some((item) => item.full_name.toLowerCase() === repo.toLowerCase()))
    throw new HttpError(
      403,
      "GitHub Appをインストールしたリポジトリを指定してください。インストール先のリポジトリはGitHubのInstalled GitHub Appsで変更できます",
    );
  const info = await new GithubLibrary(session.token, repo, "").api<{
    default_branch: string;
    permissions?: { push?: boolean };
  }>("");
  if (!info.permissions?.push)
    throw new HttpError(403, "書き込み権限のあるリポジトリを指定してください");
  const branch = data.branch?.trim() || info.default_branch;
  if (!validBranch(branch)) throw new HttpError(400, "ブランチ名を確認してください");
  if (data.create)
    await createBranch(session.token, repo, branch, data.base?.trim() || info.default_branch);
  await new GithubLibrary(session.token, repo, branch).snapshot();
  return new Response("リポジトリを開きました", {
    headers: { "Set-Cookie": await writeSession({ ...session, repo, branch }, env) },
  });
};

export const writingKeys: PrivateHandler = async (request, env, session) => {
  if (!session.userId)
    throw new HttpError(409, "API キーを保存するには GitHub に再ログインしてください");
  if (request.method === "GET") {
    const [anthropic, openai] = await Promise.all([
      readWritingKey(request, env, session, "anthropic"),
      readWritingKey(request, env, session, "openai"),
    ]);
    const login = cloudflareLoginConfigured(env)
      ? await readCloudflareLogin(request, env, session)
      : undefined;
    return json({
      anthropic: !!anthropic,
      openai: !!openai,
      ...(login !== undefined && {
        cloudflareLogin: true,
        workersAi: !!login,
        ...(login && { cloudflareAccountId: login.accountId }),
      }),
    });
  }
  if (request.method === "PUT") {
    const { provider, apiKey } = decode(
      UpdateWritingKeyBody,
      await body(request),
      () => new HttpError(400, invalidWritingRequest),
    );
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": await writeWritingKey(env, session.userId, provider, apiKey) },
    });
  }
  return text("Method not allowed", 405);
};

export const getOriginBranch: PrivateHandler = async (request, _env, session) => {
  const { repo, branch } = openedRepository(session);
  const { id } = decode(
    GetOriginBranchQueryParams,
    Object.fromEntries(new URL(request.url).searchParams),
    () => new HttpError(400, "原稿のパスが正しくありません"),
  );
  if (!originBranchId.test(id)) throw new HttpError(400, "原稿のパスが正しくありません");
  const library = new GithubLibrary(session.token, repo, branch);
  return json({ branch: await originBranch((path) => library.api(path), branch, id) });
};

export const getPublishedDate: PrivateHandler = async (request, _env, session) => {
  const { repo, branch } = openedRepository(session);
  const { id } = decode(
    GetPublishedDateQueryParams,
    Object.fromEntries(new URL(request.url).searchParams),
    () => new HttpError(400, "原稿のパスが正しくありません"),
  );
  if (!originBranchId.test(id)) throw new HttpError(400, "原稿のパスが正しくありません");
  const library = new GithubLibrary(session.token, repo, branch);
  return json({ date: await publishedDate((path) => library.api(path), branch, id) });
};
