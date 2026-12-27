# Installation

## npm

```bash
npm install @blackcube/query
```

`mysql2`, the driver, comes with the package and stays inside it: the application never imports it.

## Import

```typescript
import { Connection, Expression, Query, SortDirection } from '@blackcube/query';
```

- One entry point, the package root: a deep import (`@blackcube/query/dist/…`) does not resolve.
- ES module (`dist/index.es.js`) and CommonJS (`dist/index.cjs`), with their declarations (`dist/types/`).

## The connection

```typescript
const connection = new Connection({
    url: 'mysql://login:password@127.0.0.1:3306/blackcube',
    tablePrefix: 'bc_',
});

// ... queries ...

await connection.close();
```

- `url`: `mysql://login:password@host:port/databaseName`. A login or a password with reserved characters is
  percent-encoded; the options of the driver go in the query string (`?charset=utf8mb4_general_ci`); the charset is
  utf8mb4 when absent.
- `tablePrefix`: what `%` stands for in `{{%contents}}`, empty when absent.
- `timezone`: the time zone of the session, the one `NOW()` is read in: an offset (`+00:00`), or a name the server
  knows (`Europe/Paris`); the one of the server when absent. A `DATETIME` is never converted by it.
- `new Connection()` opens nothing: the connection opens at its first statement, and again after `close()`.
- When the server closes the connection — one that stayed idle, a restart — it opens again at the next statement.
- One `Connection` is one connection to the server, and runs one statement at a time. A process that runs statements
  in parallel, or keeps a transaction apart from other work, builds several connections.

## Scripts

```bash
npm run build   # dist/: CommonJS, ES module, declarations
npm test        # every case replays what the PHP gave for the same call
```

## Tests and measurements

The cases that read and write a database need one: copy `.env.example` to `.env` and set `DB_URL`
(`mysql://login:password@host:port/databaseName`) and `DB_TABLE_PREFIX`. They create and drop tables of their own,
named `nodeQuery…`: give them a database of their own. Without `DB_URL` they are skipped; the cases that only build
SQL still run.

Each case replays a fixture of `tests/support/fixtures/`: what the PHP (`yiisoft/db`) returned for the same call.

| Fixture | Measures |
|---|---|
| `php-condition.json` | 334 conditions: their SQL and their bound parameters |
| `php-query.json` | 218 queries built |
| `php-expression.json`, `php-quoter.json` | the expressions and the quoting of the names |
| `php-schema.json` | the schema of two tables |
| `php-dbtypecast.json` | 1 040 values converted to be written |
| `php-command.json`, `php-write.json`, `php-read.json` | the calls of the commands, of the commands that write and of the reading methods of a query |

A fixture is a measurement: it is never edited to make a test pass.
