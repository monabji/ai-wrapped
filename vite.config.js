import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";
import { api } from "./server.mjs";
const files = {
  "/skill.md": ["skills/tokenflex/SKILL.md", "text/markdown; charset=utf-8"],
  "/tokenflex.tgz": ["dist/hosted/tokenflex.tgz", "application/gzip"],
  "/connect.mjs": ["dist/hosted/connect.mjs", "text/javascript"],
};
function register(server) {
  server.middlewares.use(async (req, res, next) => {
    const file = files[req.url];
    if (!file) return next();
    try {
      const bytes = await readFile(file[0]);
      res.setHeader("Content-Type", file[1]);
      res.end(bytes);
    } catch {
      res.statusCode = 404;
      res.end("Run npm run build:public first.");
    }
  });
  server.middlewares.use(api);
}
export default defineConfig({
  server: { host: "127.0.0.1", cors: false },
  preview: { host: "127.0.0.1", cors: false },
  plugins: [
    {
      name: "usage",
      configureServer: register,
      configurePreviewServer: register,
    },
  ],
});
