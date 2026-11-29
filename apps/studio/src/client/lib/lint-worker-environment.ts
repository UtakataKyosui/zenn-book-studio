import process from "process";
import { Buffer } from "buffer";

// Some CommonJS rules access globals during initialization. Install the browser
// implementations before importing the rules, including when Vite builds a worker.
const environment = globalThis as unknown as {
  process: typeof process;
  Buffer: typeof Buffer;
  global: typeof globalThis;
};
environment.process = process;
environment.Buffer = Buffer;
environment.global = globalThis;
