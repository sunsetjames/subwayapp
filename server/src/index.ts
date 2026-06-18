/**
 * Backend entry: loads static GTFS into memory, then serves the JSON API (a thin
 * cached proxy over the protobuf GTFS-RT feeds + the routing engine). In
 * production it also serves the built web frontend.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import compression from "compression";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PORT } from "./config.js";
import { loadStaticData } from "./static/load.js";
import { api } from "./routes/api.js";

const here = dirname(fileURLToPath(import.meta.url));

function main() {
  try {
    loadStaticData();
  } catch (err) {
    console.error("\n[fatal]", err instanceof Error ? err.message : err, "\n");
    process.exit(1);
  }

  const app = express();
  app.use(cors());
  app.use(compression());
  app.use("/api", api);

  // Serve the built frontend (web/dist) in production, with SPA fallback.
  const webDist = join(here, "..", "..", "web", "dist");
  if (existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(webDist, "index.html")));
  }

  // JSON error handler — keep responses clean and never leak stack traces.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err?.status ?? 500;
    if (status >= 500) console.error("[api error]", err);
    res.status(status).json({ error: err?.message ?? "internal error" });
  });

  app.listen(PORT, () => {
    console.log(`[server] NYC subway API listening on http://localhost:${PORT}`);
  });
}

main();
