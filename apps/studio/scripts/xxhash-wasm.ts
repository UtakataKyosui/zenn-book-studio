// Mastra hashes only for semantic recall, which Studio does not use. Workers cannot compile Wasm from bytes.
export default () => Promise.reject(Error("xxhash-wasm is unavailable in the Pages worker"));
