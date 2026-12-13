import Database from "better-sqlite3";

const db = new Database(process.env.DATABASE_PATH ?? "links.db");
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    original_url TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

export type LinkRow = {
  id: number;
  code: string;
  original_url: string;
  clicks: number;
  expires_at: string | null;
  created_at: string;
};

const insertStmt = db.prepare(
  "INSERT INTO links (code, original_url, expires_at) VALUES (?, ?, ?)"
);
const findStmt = db.prepare("SELECT * FROM links WHERE code = ?");
const clickStmt = db.prepare("UPDATE links SET clicks = clicks + 1 WHERE code = ?");
const listStmt = db.prepare("SELECT * FROM links ORDER BY id DESC LIMIT ? OFFSET ?");
const countStmt = db.prepare("SELECT COUNT(*) AS total FROM links");
const deleteStmt = db.prepare("DELETE FROM links WHERE code = ?");

export function createLink(code: string, originalUrl: string, expiresAt: string | null): void {
  insertStmt.run(code, originalUrl, expiresAt);
}

export function findLinkByCode(code: string): LinkRow | undefined {
  return findStmt.get(code) as LinkRow | undefined;
}

export function incrementClicks(code: string): void {
  clickStmt.run(code);
}

export function listLinks(limit: number, offset: number): LinkRow[] {
  return listStmt.all(limit, offset) as LinkRow[];
}

export function countLinks(): number {
  return (countStmt.get() as { total: number }).total;
}

export function deleteLink(code: string): boolean {
  return deleteStmt.run(code).changes > 0;
}
