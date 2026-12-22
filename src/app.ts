import express from "express";
import { randomInt, timingSafeEqual } from "node:crypto";
import {
  countLinks,
  createLink,
  deleteLink,
  findLinkByCode,
  incrementClicks,
  listLinks,
} from "./db";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));

// Basic security headers on every response.
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

// Admin endpoints (list and delete) require the key set in
// ADMIN_API_KEY. Without it, they stay disabled (503).
function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const expected = process.env.ADMIN_API_KEY;
  if (!expected) {
    res.status(503).json({ error: "admin endpoints are disabled" });
    return;
  }
  const provided = req.get("x-api-key") ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(401).json({ error: "invalid or missing API key" });
    return;
  }
  next();
}

// Per-IP rate limit (fixed in-memory window).
// Enough for one instance; in production with several instances,
// the counter should move to shared storage (e.g. Redis).
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(envVar: string, fallbackMax: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const max = Number(process.env[envVar] ?? fallbackMax);
    const key = `${envVar}:${req.ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: "too many requests, try again later" });
      return;
    }
    next();
  };
}

const createLimiter = rateLimit("RATE_LIMIT_CREATE_MAX", 60, 15 * 60 * 1000);
const redirectLimiter = rateLimit("RATE_LIMIT_REDIRECT_MAX", 600, 60 * 1000);

function generateCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[randomInt(chars.length)];
  }
  return code;
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/links", createLimiter, (req, res) => {
  const { url, expiresInDays } = req.body ?? {};

  if (typeof url !== "string") {
    res.status(400).json({ error: "'url' field is required" });
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    res.status(400).json({ error: "invalid url" });
    return;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    res.status(400).json({ error: "only http and https are accepted" });
    return;
  }

  let expiresAt: string | null = null;
  if (expiresInDays !== undefined) {
    if (typeof expiresInDays !== "number" || expiresInDays <= 0 || expiresInDays > 365) {
      res.status(400).json({ error: "expiresInDays must be a number between 1 and 365" });
      return;
    }
    expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  }

  let code = generateCode();
  while (findLinkByCode(code)) code = generateCode();

  createLink(code, parsed.toString(), expiresAt);

  res.status(201).json({
    code,
    shortUrl: `${req.protocol}://${req.get("host")}/${code}`,
    originalUrl: parsed.toString(),
    expiresAt,
  });
});

app.get("/links", requireAdmin, (req, res) => {
  const limit = Number(req.query.limit ?? 20);
  const offset = Number(req.query.offset ?? 0);

  if (
    !Number.isInteger(limit) || limit < 1 || limit > 100 ||
    !Number.isInteger(offset) || offset < 0
  ) {
    res.status(400).json({ error: "limit must be 1-100 and offset >= 0" });
    return;
  }

  res.json({
    total: countLinks(),
    limit,
    offset,
    items: listLinks(limit, offset).map((link) => ({
      code: link.code,
      originalUrl: link.original_url,
      clicks: link.clicks,
      expiresAt: link.expires_at,
      createdAt: link.created_at,
    })),
  });
});

app.get("/links/:code/stats", requireAdmin, (req, res) => {
  const link = findLinkByCode(req.params.code);

  if (!link) {
    res.status(404).json({ error: "link not found" });
    return;
  }

  res.json({
    code: link.code,
    originalUrl: link.original_url,
    clicks: link.clicks,
    expiresAt: link.expires_at,
    createdAt: link.created_at,
  });
});

app.delete("/links/:code", requireAdmin, (req, res) => {
  if (!deleteLink(req.params.code)) {
    res.status(404).json({ error: "link not found" });
    return;
  }
  res.status(204).send();
});

app.get("/:code", redirectLimiter, (req, res) => {
  const link = findLinkByCode(req.params.code);

  if (!link) {
    res.status(404).json({ error: "link not found" });
    return;
  }

  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    res.status(410).json({ error: "link expired" });
    return;
  }

  incrementClicks(link.code);
  res.redirect(302, link.original_url);
});

// Unknown route: always JSON, never HTML.
app.use((_req, res) => {
  res.status(404).json({ error: "route not found" });
});

// Global error handler: malformed JSON becomes 400, the rest 500
// without leaking internal details.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "invalid JSON" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "internal error" });
});

export default app;
