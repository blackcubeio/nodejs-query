# @blackcube/nodejs-query

The query system of Blackcube for Node, on MySQL and MariaDB: a connection, a query builder, commands, transactions
and the schema of the tables. It is the port of what the PHP packages of Blackcube use of `yiisoft/db` and
`yiisoft/db-mysql`: the same method names, the same format of conditions, the same SQL. A database written by the PHP
is read by Node, and the other way round. No framework; the driver is `mysql2`.

## Installation

```bash
npm install @blackcube/nodejs-query
```

## Connection

```typescript
import { Connection } from '@blackcube/nodejs-query';

const connection = new Connection({
    url: 'mysql://login:password@127.0.0.1:3306/blackcube',
    tablePrefix: 'bc_',
});

// ... queries ...

await connection.close();
```

The connection opens at its first statement. It is one connection to the server: its statements run one after the
other, and a transaction holds for all of them.

A SQL is written with the names in the notation of Yii: `{{%contents}}` is the table `contents` with the prefix of
the connection, `[[name]]` is a column. They are quoted when the SQL is built.

## Queries

```typescript
import { Query, SortDirection } from '@blackcube/nodejs-query';

const rows = await new Query(connection)
    .select(['id', 'name'])
    .from('{{%contents}}')
    .andWhere({ active: true })
    .andWhere(['like', 'name', 'home'])
    .orderBy({ dateCreate: SortDirection.DESC })
    .limit(10)
    .all();
```

| To read | Method |
|---|---|
| all the rows | `await query.all()` |
| the first row, `null` without one | `await query.one()` |
| the first column of the rows | `await query.column()` |
| the first column of the first row | `await query.scalar()` |
| whether there is a row | `await query.exists()` |
| the number of rows | `await query.count()` |
| an aggregate | `await query.sum('[[price]]')`, `average`, `min`, `max` |
| the rows one after the other | `for await (const row of query.each()) { ... }` |
| the rows by batches | `for await (const rows of query.batch(100)) { ... }` |

Where the PHP keys an array by alias, a plain object is given, alone or among the items of a list:

```typescript
new Query(connection)
    .select(['c.id', { total: 'COUNT(*)' }])
    .from({ c: '{{%contents}}' })
    .innerJoin({ t: '{{%types}}' }, { 't.id': 'c.typeId' })
    .groupBy('c.id');
```

`indexBy('id')` keys the rows: `all()` and `column()` then give a `Map` by key, in the order of the rows.
`emulateExecution()` makes a query read nothing: no row, no statement sent.

## Conditions

The format is the one of Yii.

| Condition | SQL |
|---|---|
| `{ id: 12, active: true }` | `` (`id` = 12) AND (`active` = TRUE) `` |
| `{ id: [1, 2, 3] }` | `` `id` IN (1, 2, 3) `` |
| `{ parentId: null }` | `` `parentId` IS NULL `` |
| `['>=', 'level', 2]` | `` `level` >= 2 `` |
| `['like', 'name', 'home']` | `` `name` LIKE :qp0 `` with `%home%` |
| `['like', 'path', 'blog/', { mode: LikeMode.STARTS_WITH }]` | `` `path` LIKE :qp0 `` with `blog/%` |
| `['between', 'level', 1, 3]` | `` `level` BETWEEN :qp0 AND :qp1 `` with `1` and `3` |
| `['in', 'id', subQuery]` | `` `id` IN (SELECT ...) `` |
| `['exists', subQuery]` | `EXISTS (SELECT ...)` |
| `['or', { id: 1 }, { id: 2 }]` | `` (`id` = 1) OR (`id` = 2) `` |
| `['not', { active: true }]` | `` `active` <> TRUE `` |
| `'[[level]] > :min'` with `{ ':min': 2 }` | `` `level` > :min `` |
| `new Expression('LOWER([[name]]) = :n', { ':n': 'x' })` | as it is written |

As in the PHP, a string given as the value of a condition is bound, under `:qp0`, `:qp1`...; an integer, a float, a
boolean and `null` are written in the SQL. A float is written as the PHP writes it, with 14 significant digits.

## Commands

```typescript
const command = connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 });

await command.queryOne();      // a row, or null
await command.queryAll();      // the rows
await command.queryColumn();   // the first column of the rows
await command.queryScalar();   // the first column of the first row, false without a row
command.getRawSql();           // SELECT * FROM `bc_contents` WHERE `id` = 12
```

## Writing

A value is converted by the column it goes to (`dbTypecast`): the methods that write read the schema of the table,
hence their promise.

```typescript
const insert = await connection.createCommand().insert('{{%contents}}', { name: 'Home', dateCreate: new Date() });
await insert.execute();

const keys = await connection.createCommand().insertReturningPks('{{%contents}}', { name: 'Blog' });   // { id: '13' }

const update = await connection.createCommand().update('{{%contents}}', { active: false }, { id: 13 });
await update.execute();        // the number of rows changed

const upsert = await connection.createCommand().upsert('{{%slugs}}', { path: 'blog', targetId: 13 });
await upsert.execute();        // inserts, or updates the row that holds the same unique values

await connection.createCommand().delete('{{%contents}}', { id: 13 }).execute();
```

`insertBatch(table, rows, columns)` inserts several rows at once; `upsertReturning()` and `upsertReturningPks()` give
the row an upsert has written.

## Transactions

```typescript
await connection.transaction(async (db) => {
    await (await db.createCommand().insert('{{%contents}}', { name: 'Home' })).execute();
    await (await db.createCommand().insert('{{%slugs}}', { path: 'home' })).execute();
});
```

The transaction is committed when the callback ends, rolled back when it throws. `beginTransaction()` gives the
transaction to commit or to roll back by hand. A transaction opened in another one is a savepoint.

## Schema

```typescript
const table = await connection.getTableSchema('{{%contents}}');   // null when the table does not exist

table.getColumnNames();              // ['id', 'name', ...]
table.getPrimaryKey();               // ['id']
table.getColumn('dateCreate');       // a DateTimeColumn

const row = await connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = 12').queryOne();
table.getColumn('dateCreate').phpTypecast(row.dateCreate);   // a Date
```

A schema that was read is kept by the connection for an hour; `getTableSchema(name, true)` reads it again.
`connection.getSchema().setCacheDuration(seconds)` changes the hour, `null` keeps a schema for good.
`connection.getSchema().getCachedTableSchema(name)` gives the kept schema without asking the server, `null` when the
table was never read.

## Types

A command gives the values as the server writes them; the column of the schema gives them the type the PHP gives
them (`phpTypecast`, the name of the PHP).

| Column | From a command | Through its column |
|---|---|---|
| `TINYINT`, `SMALLINT`, `MEDIUMINT`, `INT`, `YEAR` | `number` | `number` |
| `BIGINT` | `number`; its digits in a `string` beyond 2^53 | the same |
| `BIGINT UNSIGNED` | `number`; its digits in a `string` beyond 2^53 | `string`, always |
| `DECIMAL` | `string` | `string` |
| `FLOAT`, `DOUBLE` | `number` | `number` |
| `CHAR`, `VARCHAR`, `TEXT`, `ENUM` | `string` | `string` |
| `DATETIME`, `TIMESTAMP`, `DATE`, `TIME` | `string` | `Date` |
| `JSON` | `string` | the decoded value |
| `BINARY`, `VARBINARY`, `BLOB` | `Buffer` | `Buffer` |
| `BIT(1)` | `Buffer` | `boolean` |
| `BIT(n)` | `Buffer` | `number` |

A `DATETIME` is read as UTC, a `TIMESTAMP` in the time zone of the session, a `DATE` at midnight UTC. A date to
write is a `Date`, a count of seconds since the epoch, or a string the server or ISO 8601 writes
(`2026-11-28 10:20:30`, `2026-11-28T10:20:30+02:00`).

## Differences with the PHP packages

- Everything that reads or writes is asynchronous, the methods that build the SQL of an `INSERT` or of an `UPDATE`
  too: they read the schema of the table.
- An array keyed by alias is a plain object; the options of a `LIKE` are a fourth item of the condition; a sort
  direction is `SortDirection.ASC` or `SortDirection.DESC`; rows keyed by `indexBy()` are a `Map`.
- An integer of a command is a `number` where PDO gives a string. A whole `number` within the 64 bits of the PHP is
  an integer, any other one a float.
- A `Date` holds the milliseconds: the microseconds of a `DATETIME(6)` are cut when it is read. A date beyond the
  year 275760 is refused.
- A date to write given in a string is read when the server or ISO 8601 writes it so; the PHP reads any string
  `date_create()` reads.
- A statement is sent to the server as a text, its parameters written in the SQL, as PDO does by default.
  `upsertReturning()` sends its two statements one after the other.
- MySQL and MariaDB only. No migration, no statement that changes a schema, no profiler. A schema that was read is
  kept in the memory of its connection, not in a cache component shared between connections.

## Scripts

```bash
npm run build   # dist/: CommonJS, ES module, declarations
npm test        # every case replays what the PHP gave for the same call
```

The cases that read and write a database need one: copy `.env.example` to `.env` and set `DB_URL`
(`mysql://login:password@host:port/databaseName`) and `DB_TABLE_PREFIX`. They create and drop tables of their own,
named `nodeQuery...`. Without `DB_URL` they are skipped.

The values measured in PHP are in `tests/support/fixtures`: 334 conditions, 218 queries, the schema of two tables,
1 040 values converted to be written, and the calls of the commands, of the commands that write and of the reading
methods of a query.

## License

BSD-3-Clause. See [LICENSE.md](LICENSE.md).

## Author

Philippe Gaultier <philippe@blackcube.io>
