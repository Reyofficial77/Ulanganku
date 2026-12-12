import { loadEnv, type Plugin } from "vite";

// Dev-only: menjalankan api/index.ts (fungsi Vercel) di dalam vite dev server,
// meniru rewrite vercel.json agar /api/* (mis. /api/auth/google) tidak 404 di localhost.
export function localApi(): Plugin {
  return {
    name: "ulanganku-local-api",
    apply: "serve",
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.root, "");
      for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined) process.env[k] = v;

      server.middlewares.use(async (req: any, res: any, next) => {
        const raw: string = req.url ?? "/";
        if (!raw.startsWith("/api/") && !raw.startsWith("/.well-known/")) return next();
        try {
          const u = new URL(raw, "http://localhost");
          const p = u.pathname.replace(/^\/api\//, "").replace(/^\//, "");
          u.searchParams.set("__p", p);
          req.url = u.pathname.startsWith("/api/") ? `/api/index${u.search}` : `/api/index${u.search}`;

          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const text = Buffer.concat(chunks).toString("utf8");
          req.body = text;
          if (text && String(req.headers["content-type"] ?? "").includes("json")) {
            try { req.body = JSON.parse(text); } catch { /* biarkan string */ }
          }
          req.query = Object.fromEntries(u.searchParams);

          res.status = (code: number) => { res.statusCode = code; return res; };
          res.json = (obj: unknown) => {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify(obj));
            return res;
          };
          res.send = (body: any) => { res.end(typeof body === "object" ? JSON.stringify(body) : body); return res; };
          res.redirect = (a: number | string, b?: string) => {
            const code = typeof a === "number" ? a : 307;
            res.statusCode = code;
            res.setHeader("Location", typeof a === "number" ? b : a);
            res.end();
            return res;
          };

          const mod = await server.ssrLoadModule("/api/index.ts");
          await mod.default(req, res);
        } catch (err) {
          server.config.logger.error(String((err as Error)?.stack ?? err));
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Dev API error" }));
          }
        }
      });
    },
  };
}
