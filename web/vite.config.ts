import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  const { HOST = "127.0.0.1", PORT = "4310", WEB_PORT = "4320" } = loadEnv(mode, root, "");
  const target = `http://127.0.0.1:${PORT}`;
  return {
    plugins: [react()],
    test: { environment: "jsdom" },
    server: {
      host: HOST,
      port: Number(WEB_PORT),
      strictPort: true,
      proxy: {
        "/udc": target,
        "/enlarge": target,
        "/vola": { target, ws: true },
        "/memento": { target, ws: true },
      },
    },
  };
});
