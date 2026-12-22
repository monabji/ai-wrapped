import { defineConfig } from "vite";
import { api } from "./server.mjs";
function register(server) {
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
