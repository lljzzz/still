import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, normalize } from "node:path";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

/**
 * Serves ./registry at /registry during development. Clone still-widgets into
 * ./registry to try catalog changes before they're published.
 */
function devRegistry(): Plugin {
  const root = resolve(__dirname, "registry");
  return {
    name: "still-dev-registry",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/registry", (req, res, next) => {
        const path = normalize(
          resolve(root, decodeURIComponent((req.url ?? "/").split("?")[0]).slice(1)),
        );
        if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile())
          return next();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        // Lets a packaged build point its catalog address here while testing.
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(readFileSync(path));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devRegistry()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: "es2022" },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __LOCAL_CATALOG__: JSON.stringify(
      existsSync(resolve(__dirname, "registry/index.json")),
    ),
  },
});
