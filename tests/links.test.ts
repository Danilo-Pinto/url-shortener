import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app";
import { createLink } from "../src/db";

process.env.ADMIN_API_KEY = "test-admin-key";
const admin = { "x-api-key": "test-admin-key" };

test("GET /health responde ok", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("POST /links cria link com código de 6 caracteres", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "https://example.com/pagina" });
  assert.equal(res.status, 201);
  assert.equal(res.body.code.length, 6);
});

test("POST /links rejeita URL inválida", async () => {
  const res = await request(app).post("/links").send({ url: "não-é-url" });
  assert.equal(res.status, 400);
});

test("GET /:code redireciona e conta o clique", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/destino" });

  const redirect = await request(app).get(`/${created.body.code}`);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, "https://example.com/destino");

  const stats = await request(app).get(`/links/${created.body.code}/stats`).set(admin);
  assert.equal(stats.body.clicks, 1);
});

test("código inexistente responde 404", async () => {
  const res = await request(app).get("/naoexiste");
  assert.equal(res.status, 404);
});

test("link expirado responde 410", async () => {
  createLink("expir1", "https://example.com", new Date(Date.now() - 1000).toISOString());
  const res = await request(app).get("/expir1");
  assert.equal(res.status, 410);
});

test("DELETE remove o link", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/apagar" });

  const deleted = await request(app).delete(`/links/${created.body.code}`).set(admin);
  assert.equal(deleted.status, 204);

  const stats = await request(app).get(`/links/${created.body.code}/stats`).set(admin);
  assert.equal(stats.status, 404);
});

test("GET /links exige chave de admin", async () => {
  const semChave = await request(app).get("/links");
  assert.equal(semChave.status, 401);

  const comChave = await request(app).get("/links?limit=2").set(admin);
  assert.equal(comChave.status, 200);
  assert.ok(Array.isArray(comChave.body.items));
  assert.ok(comChave.body.items.length <= 2);
});

test("DELETE sem chave de admin é recusado", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/protegido" });
  const res = await request(app).delete(`/links/${created.body.code}`);
  assert.equal(res.status, 401);
});

test("paginação inválida responde 400", async () => {
  const res = await request(app).get("/links?limit=0").set(admin);
  assert.equal(res.status, 400);
});

test("expiresInDays inválido responde 400", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "https://example.com", expiresInDays: -1 });
  assert.equal(res.status, 400);
});

test("protocolo proibido responde 400", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "javascript:alert(1)" });
  assert.equal(res.status, 400);
});

test("JSON malformado responde 400 em JSON", async () => {
  const res = await request(app)
    .post("/links")
    .set("Content-Type", "application/json")
    .send("{invalido");
  assert.equal(res.status, 400);
  assert.equal(res.body.error, "JSON inválido");
});

test("rota desconhecida responde 404 em JSON", async () => {
  const res = await request(app).get("/rota/que/nao/existe");
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "rota não encontrada");
});

test("criação acima do limite responde 429", async () => {
  process.env.RATE_LIMIT_CREATE_MAX = "1";
  try {
    const res = await request(app)
      .post("/links")
      .send({ url: "https://example.com/acima-do-limite" });
    assert.equal(res.status, 429);
  } finally {
    delete process.env.RATE_LIMIT_CREATE_MAX;
  }
});

test("stats sem chave de admin é recusado", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/stats-protegido" });
  const res = await request(app).get(`/links/${created.body.code}/stats`);
  assert.equal(res.status, 401);
});
