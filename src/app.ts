import express from "express";
import { randomInt } from "node:crypto";
import {
  countLinks,
  createLink,
  deleteLink,
  findLinkByCode,
  incrementClicks,
  listLinks,
} from "./db";

const app = express();
app.use(express.json());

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

app.post("/links", (req, res) => {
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

app.get("/links", (req, res) => {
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

app.get("/links/:code/stats", (req, res) => {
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

app.delete("/links/:code", (req, res) => {
  if (!deleteLink(req.params.code)) {
    res.status(404).json({ error: "link não encontrado" });
    return;
  }
  res.status(204).send();
});

app.get("/:code", (req, res) => {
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

export default app;
