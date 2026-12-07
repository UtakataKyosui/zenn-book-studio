// The entry for the Cloudflare Worker. It re-exports only modules that avoid `node:fs`
// and `node:path`, so it bundles for workerd (`node:crypto` needs `nodejs_compat`).
// The Worker adds its own tools, such as ones that open pull requests, on the returned server,
// with the same input schemas and result helpers as the tools here.

export {
  createStudioMcpServer,
  proposeManuscriptUpdate,
  revisionOf,
  serverInstructions,
  serverName,
  type FetchLinks,
  type ManuscriptSource,
  type StudioMcpOptions,
} from "./server.ts";
export { json, ManuscriptId, maxText, ProtectedBlocks, Task, toolError } from "./shared.ts";
