/** Wraps a reader so each manuscript is read at most once per call site. */
export function memoRead(
  read: (id: string) => string | Promise<string>,
): (id: string) => Promise<string> {
  const cache = new Map<string, Promise<string>>();
  return (id) => {
    let pending = cache.get(id);
    if (!pending) {
      pending = Promise.resolve().then(() => read(id));
      cache.set(id, pending);
    }
    return pending;
  };
}
