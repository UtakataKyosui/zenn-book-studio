# @utakatakyosui/github-content-store

Use a branch of a GitHub repository as a content store from any runtime that has `fetch`, such as Cloudflare Workers. It has no dependencies and uses only the Git data API.

It was extracted from [Zenn Book Studio](https://github.com/UtakataKyosui/zenn-book-studio), which edits Zenn manuscripts stored in a user's own repository. Nothing in it is specific to Zenn.

- **Cheap reads.** A snapshot is the branch head plus its recursive tree. Trees are cached by commit SHA and blobs by blob SHA, so an unchanged branch costs one ref request.
  Blobs are fetched as raw bytes, without the base64 wrapper.
- **Writes never overwrite.** A commit compares each file with the content you read, and the ref is moved with `force: false`. A concurrent change fails with a 409 instead of being lost.
- **Pull requests only, if you want.** `createPullRequest` and `appendToPullRequest` commit to a branch with a prefix you choose and never touch the base branch.
- **No secrets in errors.** Failed calls keep no headers, tokens or upstream bodies, and map to a status and a message you can show.

```ts
import { GithubStore } from "@utakatakyosui/github-content-store";

const store = new GithubStore({
  token, // the user's own token
  repo: "owner/name",
  branch: "main",
  isListed: (path) => path.startsWith("posts/") && path.endsWith(".md"),
});

const snapshot = await store.snapshot();
store.files(snapshot); // ["posts/hello.md", ...]
const text = await store.read(snapshot, "posts/hello.md");
const revision = store.revision(snapshot, "posts/hello.md"); // the blob SHA

await store.commit(
  snapshot,
  [{ path: "posts/hello.md", source: text + "\nMore.", original: text }],
  "Edit hello",
); // throws HttpError(409) if the file changed after you read it
```

`source: null` deletes a file and `original: null` creates one. For binary files, `createBlob(bytes)` returns a blob SHA that you commit with `push(snapshot, entries, message)`.

## Pull requests

```ts
import { createPullRequest, appendToPullRequest } from "@utakatakyosui/github-content-store";

const options = { token, repo: "owner/name", branchPrefix: "bot/" };
const pull = await createPullRequest(options, "main", {
  title: "Fix typos",
  changes: [{ path: "posts/hello.md", source, original }],
});
await appendToPullRequest(options, pull.number, { changes: [...] });
```

`appendToPullRequest` accepts only open pull requests of the repository itself whose head branch starts with `branchPrefix`. It refuses forks.

## Options

| Option             | Meaning                                                                        |
| ------------------ | ------------------------------------------------------------------------------ |
| `isListed(path)`   | Files that `files()` lists. Default: every regular file.                       |
| `isEditable(path)` | Files that `read()` and `commit()` accept. Default: the same as `isListed`.    |
| `maxFileBytes`     | The largest text file read or written. Default: 4 MiB.                         |
| `userAgent`        | The `User-Agent` header. GitHub requires one.                                  |
| `messages`         | Replaces any of the error messages (`defaultMessages` lists them, in English). |

Errors are `HttpError` with a `status`. Cached trees and blobs live as long as the isolate. Call `clearTreeCache()` and `clearBlobCache()` in tests whose fake GitHub reuses SHAs.

## Limits

- Only regular files (mode `100644`) are read. A repository whose recursive tree GitHub truncates is refused with a 413.
- Text is UTF-8. Reading invalid UTF-8 throws.

## License

MIT
