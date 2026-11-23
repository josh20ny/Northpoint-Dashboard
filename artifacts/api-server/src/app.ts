import express, { type Express } from "express";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { projectRoot } from "./lib/documents";
import path from "node:path";
import cookieParser from "cookie-parser";
import { sessionMiddleware } from "./middlewares/session";
import { AccessError } from "./lib/administration";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
// Same-origin API; no permissive cross-origin credential access.
// Weekly response details exceed the default small JSON limit; keep the larger
// bound scoped to this Admin-only import route.
app.use("/api/v1/admin/scorecard-history-imports", express.json({ limit: "1mb" }));
app.use(express.json({ limit: "64kb" }));
app.use(express.urlencoded({ extended: true, limit: "64kb" }));
app.use(cookieParser());
app.use("/api", sessionMiddleware);

app.use("/api", router);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});
// Optional single-origin gateway for ordinary Git/local hosting. Replit uses
// the managed web/API services instead. No migrations run on startup.
if (process.env.SERVE_WEB === "true") {
  const webRoot = path.join(projectRoot(), "artifacts/northpoint-dashboard/dist/public");
  app.use(express.static(webRoot, { index: false }));
  app.get("/{*page}", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path.join(webRoot, "index.html"));
  });
}
app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});
app.use(
  (error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof AccessError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    const code = (error as { code?: string }).code;
    if (code === "23505") {
      res.status(409).json({ error: "A matching record already exists" });
      return;
    }
    if (code === "23503" || code === "23514" || code === "22007" || code === "22008") {
      res.status(400).json({ error: "Invalid record references, dates or values" });
      return;
    }
    const status = (error as { status?: number }).status;
    if (status === 400 || status === 413) {
      res.status(status).json({ error: status === 413 ? "Request too large" : "Invalid request" });
      return;
    }
    req.log.error({ event: "request_failed" }, "Request failed");
    res.status(500).json({ error: "Internal server error" });
  },
);

export default app;
