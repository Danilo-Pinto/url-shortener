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

// Cabeçalhos de segurança básicos em todas as respostas.
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

// Endpoints administrativos (listar e apagar) exigem a chave definida
// em ADMIN_API_KEY. Sem a variável, eles ficam desabilitados (503).
function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const expected = process.env.ADMIN_API_KEY;
  if (!expected) {
    res.status(503).json({ error: "endpoints administrativos desabilitados" });
    return;
  }
  const provided = req.get("x-api-key") ?? "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(401).json({ error: "chave de API inválida ou ausente" });
    return;
  }
  next();
}

// Limite de requisições por IP (janela fixa em memória).
// Suficiente para uma instância; em produção com várias instâncias,
// o contador deve ir para um armazenamento compartilhado (ex.: Redis).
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
      res.status(429).json({ error: "muitas requisições, tente mais tarde" });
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
    res.status(400).json({ error: "campo 'url' é obrigatório" });
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    res.status(400).json({ error: "url inválida" });
    return;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    res.status(400).json({ error: "só aceitamos http e https" });
    return;
  }

  let expiresAt: string | null = null;
  if (expiresInDays !== undefined) {
    if (typeof expiresInDays !== "number" || expiresInDays <= 0 || expiresInDays > 365) {
      res.status(400).json({ error: "expiresInDays deve ser um número entre 1 e 365" });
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
    res.status(400).json({ error: "limit deve ser 1-100 e offset >= 0" });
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
    res.status(404).json({ error: "link não encontrado" });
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
    res.status(404).json({ error: "link não encontrado" });
    return;
  }
  res.status(204).send();
});

app.get("/:code", redirectLimiter, (req, res) => {
  const link = findLinkByCode(req.params.code);

  if (!link) {
    res.status(404).json({ error: "link não encontrado" });
    return;
  }

  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    res.status(410).json({ error: "link expirado" });
    return;
  }

  incrementClicks(link.code);
  res.redirect(302, link.original_url);
});

// Rota desconhecida: sempre JSON, nunca HTML.
app.use((_req, res) => {
  res.status(404).json({ error: "rota não encontrada" });
});

// Tratador global de erros: JSON malformado vira 400, o resto vira 500
// sem vazar detalhes internos.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "JSON inválido" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "erro interno" });
});

export default app;
