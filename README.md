<p align="center">
  <img src="assets/banner.svg" alt="URL Shortener" width="100%" />
</p>

# URL Shortener

REST API for shortening URLs, with click counting, optional
expiration, paginated listing and automated tests.

[Português](README.pt-BR.md)

[![CI](https://github.com/Danilo-Pinto/url-shortener/actions/workflows/ci.yml/badge.svg)](https://github.com/Danilo-Pinto/url-shortener/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

## Stack

- Node.js + TypeScript
- Express
- SQLite (better-sqlite3)

## Running locally

```bash
npm install
npm run dev
```

The server starts at `http://localhost:3000`.

## Endpoints

| Method | Route                 | Description                              |
|--------|-----------------------|------------------------------------------|
| GET    | `/health`             | Check whether the API is up              |
| POST   | `/links`              | Create a short link                      |
| GET    | `/:code`              | Redirect to the original URL             |
| GET    | `/links`              | List links (limit/offset, key required)  |
| GET    | `/links/:code/stats`  | Link statistics (key required)           |
| DELETE | `/links/:code`        | Delete a link (key required)             |

### Create a link

```bash
curl -X POST http://localhost:3000/links \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","expiresInDays":7}'
```

## Running with Docker

```bash
docker compose up --build
```

The API starts at `http://localhost:3000` and the SQLite database is
persisted in the `links-data` volume.

## Tests

```bash
npm test
```

Tests run against an in-memory database and do not touch real data.

## Technical decisions

- **302 instead of 301:** the temporary redirect ensures every click
  goes through the server and gets counted.
- **Prepared statements:** values are never concatenated into SQL,
  which prevents SQL injection.
- **App separated from server:** `app.ts` builds the API and
  `server.ts` only opens the port, so tests run without a server.
- **410 for expired links:** distinguishes "existed and expired"
  from "never existed" (404).

## CI

Every push and pull request runs on GitHub Actions: clean install
(`npm ci`), type checking, automated tests and Docker image build.

## Security

- **Admin endpoints:** listing (`GET /links`), link statistics
  (`GET /links/:code/stats`) and deleting (`DELETE /links/:code`)
  require the `x-api-key` header matching the `ADMIN_API_KEY`
  environment variable. Without the variable set, these endpoints
  are disabled.
- **Per-IP rate limiting:** link creation is limited to 60 requests
  every 15 minutes and redirects to 600 per minute (adjustable via
  `RATE_LIMIT_CREATE_MAX` and `RATE_LIMIT_REDIRECT_MAX`).
- **Errors always in JSON**, including malformed JSON (400) and
  unknown routes (404).

## License

MIT. See [LICENSE](LICENSE).
