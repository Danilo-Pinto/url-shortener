<p align="center">
  <img src="assets/banner.svg" alt="URL Shortener" width="100%" />
</p>

# Encurtador de URLs

API REST para encurtar URLs, com contagem de cliques, expiração
opcional, listagem paginada e testes automatizados.

[English](README.md)

## Stack

- Node.js + TypeScript
- Express
- SQLite (better-sqlite3)

## Como rodar

```bash
npm install
npm run dev
```

O servidor sobe em `http://localhost:3000`.

## Endpoints

| Método | Rota                  | Descrição                              |
|--------|-----------------------|----------------------------------------|
| GET    | `/health`             | Verifica se a API está no ar           |
| POST   | `/links`              | Cria um link curto                     |
| GET    | `/:code`              | Redireciona para a URL original        |
| GET    | `/links`              | Lista links (limit/offset, requer chave) |
| GET    | `/links/:code/stats`  | Estatísticas de um link (requer chave) |
| DELETE | `/links/:code`        | Remove um link (requer chave)          |

### Criar um link

```bash
curl -X POST http://localhost:3000/links \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","expiresInDays":7}'
```

## Rodando com Docker

```bash
docker compose up --build
```

A API sobe em `http://localhost:3000` e o banco SQLite fica
persistido no volume `links-data`.

## Testes

```bash
npm test
```

Os testes rodam com banco em memória e não afetam os dados reais.

## Decisões técnicas

- **302 em vez de 301:** o redirecionamento temporário garante que
  cada clique passe pelo servidor e seja contado.
- **Prepared statements:** valores nunca são concatenados no SQL,
  o que impede injeção de SQL.
- **App separado do servidor:** `app.ts` monta a API e `server.ts`
  só abre a porta, o que permite testar sem subir servidor.
- **410 para link expirado:** diferencia "existiu e venceu" de
  "nunca existiu" (404).

## CI

Cada push e pull request roda no GitHub Actions: instalação limpa
(`npm ci`), checagem de tipos, testes automatizados e build da
imagem Docker.

## Segurança

- **Endpoints administrativos:** listar (`GET /links`), ver estatísticas
  (`GET /links/:code/stats`) e apagar (`DELETE /links/:code`) exigem o cabeçalho `x-api-key` com o valor
  da variável de ambiente `ADMIN_API_KEY`. Sem a variável definida,
  esses endpoints ficam desabilitados.
- **Rate limit por IP:** criação de links limitada a 60 requisições
  a cada 15 minutos e redirecionamentos a 600 por minuto
  (ajustável via `RATE_LIMIT_CREATE_MAX` e `RATE_LIMIT_REDIRECT_MAX`).
- **Erros sempre em JSON**, incluindo JSON malformado (400) e rota
  desconhecida (404).

## Licença

MIT. Veja [LICENSE](LICENSE).
