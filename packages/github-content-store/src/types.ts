export interface TreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
  size?: number;
}

export interface Snapshot {
  /** The commit SHA the branch pointed at when the snapshot was taken. */
  head: string;
  /** The root tree SHA of that commit. */
  tree: string;
  /** Shared with other requests through the tree cache, so it is frozen. */
  entries: readonly Readonly<TreeEntry>[];
}

/** A change to one file. `source` is the new text (`null` deletes); `original` is the text that was read (`null` creates). */
export interface FileChange {
  path: string;
  source: string | null;
  original: string | null;
}
