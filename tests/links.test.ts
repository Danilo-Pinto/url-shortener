import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app";
import { createLink } from "../src/db";

process.env.ADMIN_API_KEY = "test-admin-key";
const admin = { "x-api-key": "test-admin-key" };

test("GET /health responds ok", async () => {
  const res = await request(app).get("/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("POST /links creates a link with a 6-character code", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "https://example.com/page" });
  assert.equal(res.status, 201);
  assert.equal(res.body.code.length, 6);
});

test("POST /links rejects an invalid URL", async () => {
  const res = await request(app).post("/links").send({ url: "not-a-url" });
  assert.equal(res.status, 400);
});

test("GET /:code redirects and counts the click", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/target" });

  const redirect = await request(app).get(`/${created.body.code}`);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, "https://example.com/target");

  const stats = await request(app).get(`/links/${created.body.code}/stats`).set(admin);
  assert.equal(stats.body.clicks, 1);
});

test("unknown code responds 404", async () => {
  const res = await request(app).get("/naoexiste");
  assert.equal(res.status, 404);
});

test("expired link responds 410", async () => {
  createLink("expir1", "https://example.com", new Date(Date.now() - 1000).toISOString());
  const res = await request(app).get("/expir1");
  assert.equal(res.status, 410);
});

test("DELETE removes the link", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/delete-me" });

  const deleted = await request(app).delete(`/links/${created.body.code}`).set(admin);
  assert.equal(deleted.status, 204);

  const stats = await request(app).get(`/links/${created.body.code}/stats`).set(admin);
  assert.equal(stats.status, 404);
});

test("GET /links requires the admin key", async () => {
  const withoutKey = await request(app).get("/links");
  assert.equal(withoutKey.status, 401);

  const withKey = await request(app).get("/links?limit=2").set(admin);
  assert.equal(withKey.status, 200);
  assert.ok(Array.isArray(withKey.body.items));
  assert.ok(withKey.body.items.length <= 2);
});

test("DELETE without the admin key is refused", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/protected" });
  const res = await request(app).delete(`/links/${created.body.code}`);
  assert.equal(res.status, 401);
});

test("invalid pagination responds 400", async () => {
  const res = await request(app).get("/links?limit=0").set(admin);
  assert.equal(res.status, 400);
});

test("invalid expiresInDays responds 400", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "https://example.com", expiresInDays: -1 });
  assert.equal(res.status, 400);
});

test("forbidden protocol responds 400", async () => {
  const res = await request(app)
    .post("/links")
    .send({ url: "javascript:alert(1)" });
  assert.equal(res.status, 400);
});

test("malformed JSON responds 400 as JSON", async () => {
  const res = await request(app)
    .post("/links")
    .set("Content-Type", "application/json")
    .send("{invalid");
  assert.equal(res.status, 400);
  assert.equal(res.body.error, "invalid JSON");
});

test("unknown route responds 404 as JSON", async () => {
  const res = await request(app).get("/route/that/does/not/exist");
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "route not found");
});

test("creation above the limit responds 429", async () => {
  process.env.RATE_LIMIT_CREATE_MAX = "1";
  try {
    const res = await request(app)
      .post("/links")
      .send({ url: "https://example.com/above-the-limit" });
    assert.equal(res.status, 429);
  } finally {
    delete process.env.RATE_LIMIT_CREATE_MAX;
  }
});

test("stats without the admin key is refused", async () => {
  const created = await request(app)
    .post("/links")
    .send({ url: "https://example.com/protected-stats" });
  const res = await request(app).get(`/links/${created.body.code}/stats`);
  assert.equal(res.status, 401);
});
