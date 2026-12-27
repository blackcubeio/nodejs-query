# query — Integration

## Split

- Package: `Connection` and everything reached through it. No configuration file, no global state: a `Connection` is built by the caller and passed where it is needed.
- Caller: builds the connection from its own configuration, closes it, decides how many connections it needs.
- The models of `@blackcube/active-record` read and write through the connection that package is given (`ConnectionProvider.set()`); use this package directly for SQL that is not a model.

## Installation and import

```bash
npm install @blackcube/query
```

```typescript
import { Connection, Expression, Query, SortDirection } from '@blackcube/query';

const connection = new Connection({ url: process.env.DB_URL as string, tablePrefix: process.env.DB_TABLE_PREFIX ?? '' });
```

- One entry point, the package root (`package.json:19-25`); ES module and CommonJS builds, with declarations.
- Dependencies installed with it: `@blackcube/php-compat`, `mysql2` (`package.json:32-35`). `mysql2` is never imported by the caller: the driver stays in `Connection`.
- The URL: `mysql://login:password@host:port/databaseName`; reserved characters of the login and of the password percent-encoded; driver options in the query string (`?charset=utf8mb4_general_ci`); utf8mb4 when no charset is given (`src/query.interfaces.ts:58-72`).
- `timezone`: the zone of the session, so of `NOW()` — an offset (`+00:00`) or a name the server knows (`Europe/Paris`), sent as `SET time_zone` each time the connection opens; the one of the server when absent. An unknown name → `QueryError` at the opening. `DATETIME` columns are not converted by it; `TIMESTAMP` columns are, by the server.

## Lifetime of a connection

- `new Connection(options)` opens nothing: the connection opens at its first statement.
- `await connection.close()` at the end of the process or of the unit of work; a statement after `close()` opens it again.
- A process that lives long keeps its `Connection`: when the server closes it (an idle connection past `wait_timeout`, a restart), the next statement opens it again. No ping, no reconnection to write.
- One `Connection` is one server connection and runs one statement at a time. There is no pool in the package: a process that must run statements in parallel, or keep a transaction apart from other work, builds several connections.

## Build

| Script (`package.json:47-54`) | Does |
|---|---|
| `npm run build` | `rimraf ./dist`, `tsc --emitDeclarationOnly`, `rollup -c`: `dist/index.cjs`, `dist/index.es.js`, `dist/types/` |
| `npm run build:watch` | `rollup -cw` |
| `npm test` | Jest in ES-module mode, with `--env-file-if-exists=.env` |
| `npm publish` | `prepublishOnly`: `npm run build` first, so the published `dist/` is built from the published `src/` |

## Tests

- Real MySQL / MariaDB database, real rows, no mock (`jest.config.js`). 11 suites, 126 tests on 2026-12-24.
- Copy `.env.example` to `.env` and set `DB_URL` and `DB_TABLE_PREFIX`. The suite creates and drops tables of its own in that database, named `nodeQuery…`: give it a database of its own.
- Without `DB_URL` the cases that need a server are skipped (`dbDescribe`, `tests/support/database-helper.ts`); the cases that only build SQL still run.
- `TestConnection` (same file) extends `Connection` and counts the statements sent: a case proves with it that a call sent nothing.
- Fixtures (`tests/support/fixtures/*.json`) hold what PHP (`yiisoft/db`) returned for the same call:

| Fixture | Measures |
|---|---|
| `php-condition.json` | 334 conditions: SQL and bound parameters |
| `php-query.json` | 218 queries built |
| `php-expression.json`, `php-quoter.json` | expressions and quoting |
| `php-schema.json` | the schema of two tables |
| `php-dbtypecast.json` | 1 040 values converted to be written |
| `php-command.json`, `php-write.json`, `php-read.json` | the calls of the commands, of the writes, of the reading methods of a query |

A fixture is a measurement: never edit one to make a test pass.

## Differences of form with `yiisoft/db`

| PHP | Here |
|---|---|
| synchronous | every method that reaches the server returns a promise, the `Command` builders of `insert` / `update` / `upsert` included |
| array keyed by alias | plain object, alone or in a list |
| `['like', 'a', 'b', 'escape' => false]` | `['like', 'a', 'b', { escape: false }]` |
| `SORT_ASC`, `SORT_DESC` | `SortDirection.ASC`, `SortDirection.DESC` |
| array keyed by `indexBy()` | `Map` |
| PDO gives integers as strings | a `number`; a string of digits past 2^53 |
| `DateTimeImmutable` | `Date` (milliseconds; a date past the year 275760 is refused) |
| any string `date_create()` reads | a string the server or ISO 8601 writes |
