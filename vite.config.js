import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";
import { api } from "./server.mjs";
function register(server) {
  server.middlewares.use(async (req, res, next) => {
    const skill = req.url === "/skill.md";
    if (!skill && req.url !== "/tokenflex.tgz") return next();
    try {
      const bytes = await readFile(
        skill ? "skills/tokenflex/SKILL.md" : "dist/hosted/tokenflex.tgz",
      );
      res.setHeader(
        "Content-Type",
        skill ? "text/markdown; charset=utf-8" : "application/gzip",
      );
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
