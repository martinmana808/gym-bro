import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The same "@/…" alias the app uses (tsconfig paths), so tests can import
// modules that import each other that way.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});
