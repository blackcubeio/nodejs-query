# Documentation — @blackcube/nodejs-query

The query system of Blackcube for Node, on MySQL and MariaDB: a connection, a query builder, commands, transactions
and the schema of the tables. It is the port of what the PHP packages of Blackcube use of `yiisoft/db` and
`yiisoft/db-mysql`: the same method names, the same format of conditions, the same SQL. A database written by the PHP
is read by Node, and the other way round. No framework; the driver is `mysql2`.

## What this package gives you

```
  new Connection({ url, tablePrefix: 'bc_' })
        │
        ├─ new Query(connection).from('{{%contents}}').andWhere({ active: true }).all()
        │      SELECT * FROM `bc_contents` WHERE `active` = TRUE           → the rows
        │
        ├─ connection.createCommand('SELECT … WHERE [[id]] = :id', { ':id': 12 }).queryOne()
        ├─ (await connection.createCommand().insert('{{%contents}}', { name: 'Home' })).execute()
        ├─ connection.transaction(async (db) => { … })                      → committed, or rolled back
        │
        └─ connection.getTableSchema('{{%contents}}')                       → the columns, the keys,
                                                                              the types of the PHP
```

## Contents

| File | Topic |
|---|---|
| [installation.md](installation.md) | Install, import, the connection, the tests and their measurements |
| [connection.md](connection.md) | The connection, the commands, writing, the transactions |
| [query.md](query.md) | Building a `SELECT`, reading its rows |
| [conditions.md](conditions.md) | The format of the conditions and the SQL they give |
| [schema.md](schema.md) | The schema of a table, its columns, the types of the values |

## When to use what

| You want to… | Use |
|---|---|
| Read rows with a condition, a sort, a limit | `new Query(connection)` and its reads |
| Run a SQL you wrote | `connection.createCommand(sql, params)` |
| Insert, update, upsert or delete rows | `connection.createCommand().insert()`, `update()`, `upsert()`, `delete()` |
| Run several statements as one | `connection.transaction(callback)` |
| Know the columns and the keys of a table | `connection.getTableSchema(name)` |
| Give a value the type the PHP gives it | the column of the schema: `phpTypecast()` |
| Read and write models | `@blackcube/nodejs-active-record`, on this connection |

## Conventions

- **The names of Yii.** `{{%contents}}` is the table `contents` with the prefix of the connection, `[[name]]` a
  column; they are quoted when the SQL is built.
- **The conditions of Yii.** A hash `{ column: value }`, an operator list `['like', 'name', 'home']`, a SQL with its
  parameters, or an expression.
- **What reaches the server is a promise.** The reads, `execute()`, the transactions, the schema — and the commands
  that build an `INSERT`, an `UPDATE` or an upsert, since they read the schema of the table.
- **One connection, one statement at a time.** A `Connection` is one connection to the server, as the PDO of the
  PHP; a transaction holds for all its statements.
- **Measured against the PHP.** Every condition, query, value and command of the tests replays what `yiisoft/db` gave
  for the same call.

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
