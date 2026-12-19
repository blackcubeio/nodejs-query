# Schema and types

## The schema of a table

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
them (`phpTypecast`, the name of the PHP). Towards the server, `dbTypecast` converts a value for its column.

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

## Dates

A `DATETIME` is read as UTC, a `TIMESTAMP` in the time zone of the session, a `DATE` at midnight UTC. A date to write
is a `Date`, a count of seconds since the epoch, or a string the server or ISO 8601 writes (`2026-11-28 10:20:30`,
`2026-11-28T10:20:30+02:00`).

A `Date` holds the milliseconds: the microseconds of a `DATETIME(6)` are cut when it is read. A date beyond the year
275760 is refused.
