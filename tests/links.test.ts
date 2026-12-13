import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app";
import { createLink } from "../src/db";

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

  const stats = await request(app).get(`/links/${created.body.code}/stats`);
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

  const deleted = await request(app).delete(`/links/${created.body.code}`);
  assert.equal(deleted.status, 204);

  const stats = await request(app).get(`/links/${created.body.code}/stats`);
  assert.equal(stats.status, 404);
});
