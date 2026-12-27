# query — Connection, commands, transactions

Files: `src/connection.ts`, `src/command.ts`, `src/transaction.ts`, `src/data-reader.ts`, `src/server-info.ts`.

## `Connection` (port of `Yiisoft\Db\Mysql\Connection`)

```typescript
const connection = new Connection({ url: 'mysql://login:password@127.0.0.1:3306/blackcube', tablePrefix: 'bc_' });
```

`IConnectionOptions` (`src/query.interfaces.ts:58-72`): `url` (`mysql://login:password@host:port/databaseName`; a login or a password with reserved characters is percent-encoded; driver options go in the query string; the charset is utf8mb4 when absent), `tablePrefix` (what `%` stands for in `{{%table}}`, empty when absent), `timezone` (the zone of the session, `+00:00` or `Europe/Paris`; the one of the server when absent).

| Method | Returns |
|---|---|
| `createCommand(sql: string \| null = null, params: IParams = {})` | a `Command` |
| `transaction<T>(callback: (connection) => Promise<T> \| T, isolationLevel: string \| null = null)` | `Promise<T>`: commit when the callback ends, rollback when it throws, the error goes on (`:334-352`) |
| `beginTransaction(isolationLevel: string \| null = null)` | `Promise<Transaction>` |
| `getTransaction()` | the `Transaction` or `null` |
| `getTableSchema(name: string, refresh = false)` | `Promise<TableSchema \| null>` |
| `getSchema()`, `getQueryBuilder()`, `getQuoter()`, `getColumnFactory()`, `getServerInfo()` | the objects of the connection, one of each |
| `getLastInsertId()` | `string`, `'0'` before any insert (`:93`, `:298`) |
| `getTablePrefix()`, `setTablePrefix(value)` | |
| `open()`, `close()`, `isActive()`, `isInTransaction()` | `open()` throws `QueryError` when the server cannot be reached or does not know the `timezone`, the driver error as `cause`, or while the transaction of a lost connection is not rolled back (`:262-271`) |
| `isSavepointEnabled()`, `setEnableSavepoint(value)` | savepoints are used by default (`:89`) |
| `send(sql: string, params: Record<string, Param> = {})` | `Promise<IStatementResult>`: the one place a statement goes to the driver |

How a statement is sent (`send()`, `:290-307`; `interpolated()`, `:425-466`):

- The statement goes as **text**, its parameters written in the SQL by the package as SQL literals, as PDO does by default. Every `:name` found out of the quoted strings and of the comments is replaced; a list of parameters fills the `?` in order.
- Parameters that do not match the placeholders → `QueryError: Invalid parameter number: number of bound variables does not match number of tokens`.
- The driver is opened with `dateStrings`, `jsonStrings`, `supportBigNumbers` and without the `FOUND_ROWS` flag (`:32-43`): an `UPDATE` counts the rows it **changes**, as PDO does.
- `IStatementResult`: `rows`, `columns` (names in order), `affectedRows` (the number of rows for a `SELECT`).

A connection the server has closed (an idle one past `wait_timeout`, a restart, a `KILL`):

- The driver tells it by its `error` and `end` events, listened to when the connection opens (`openDriver()`, `:406-418`); an error marked `fatal` on a call does the same (`callDriver()`, `:366-380`). `releaseDriver()` (`:482-492`) forgets the driver: `isActive()` is `false`, and the next statement opens another connection, its time zone set again.
- The statement that was running when the server closed the connection receives the error of the driver; it is not sent again.
- A transaction that was open is lost, the server has rolled it back. `Transaction.isConnectionLost()` is `true`, and the connection does not open again: every statement and `beginTransaction()` → `QueryError: Connection lost: the server has rolled the transaction back.`, until each level of the transaction is closed by `rollBack()` (or by `commit()`, which throws). `connection.transaction()` does it for its callback.

## `Command`

```typescript
const command = connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 });
```

Reads:

| Method | Returns |
|---|---|
| `queryAll()` | `Promise<Array<Record<string, unknown>>>` |
| `queryOne()` | the first row, `null` without one |
| `queryColumn()` | the first column of the rows |
| `queryScalar()` | the first column of the first row; `null` when it is `NULL`, **`false`** when there is no row (`:232-237`) |
| `query()` | a `DataReader` to iterate with `for await`; the statement runs when the reading starts (`:193-200`) |
| `execute()` | `Promise<number>`: rows changed, inserted or deleted; `0` without a SQL (`:81-89`) |

Writes — each **builds** the statement, asynchronously, and returns the command; `execute()` runs it:

| Method | Statement |
|---|---|
| `await insert(table, columns: IColumnValues \| Query)` | `INSERT`, or `INSERT INTO … SELECT` |
| `await insertBatch(table, rows: Iterable<IBatchRow>, columns: string[] = [])` | several rows at once; the names of the first row when `columns` is empty |
| `await update(table, columns, condition = '', from = null, params = {})` | `UPDATE`; every row without a condition |
| `await upsert(table, insertColumns, updateColumns: IColumnValues \| boolean = true)` | `INSERT … ON DUPLICATE KEY UPDATE`; `true` updates every inserted non-unique column, values by column name are the ones to update with, `false` leaves the existing row (`INSERT IGNORE`; `src/dml-query-builder.ts:137-168`) |
| `delete(table, condition = '', params = {})` | `DELETE`; synchronous, it reads no schema (`:68`) |

Writes that run and return:

| Method | Returns |
|---|---|
| `await insertReturningPks(table, columns)` | the primary key by column name: `getLastInsertId()` for an auto-increment column, the given or default value otherwise; `{}` without a primary key (`:164-185`) |
| `await upsertReturning(table, insertColumns, updateColumns = true, returnColumns: string[] \| null = null)` | the row as the table holds it after; two statements sent one after the other (`:298-321`) |
| `await upsertReturningPks(table, insertColumns, updateColumns = true)` | the primary key of that row |

```typescript
await (await connection.createCommand().insert('{{%contents}}', { name: 'Home', dateCreate: new Date() })).execute();
const keys = await connection.createCommand().insertReturningPks('{{%contents}}', { name: 'Blog' });   // { id: '13' }
```

- The value of an auto-increment key comes back as a **string** (`'13'`): convert it with the column (`phpTypecast`) or let `@blackcube/active-record` do it.
- `insertReturningPks()` with a query on a table whose key is not generated, and `upsertReturning()` when MySQL cannot read the row back (a unique value updated to another one, a `null` unique value) → `NotSupportedError`.

A bound parameter is written by its JavaScript type, not by a column (measured on the build, 2026-12-09): a string quoted and escaped (`'O\'Reilly'`), a number as is, a boolean `TRUE` / `FALSE`, `null` `NULL`, bytes `0x6162`. **A `Date` is not a parameter**: it is written with its `toString()`. Bind the string the server expects, or convert with the column: `table.getColumn('dateCreate').dbTypecast(date)` (`schema.md`). The writes (`insert`, `update`, `upsert`) do that conversion themselves.

SQL and parameters: `setSql(sql)` quotes `{{%table}}` and `[[column]]` and drops the bound parameters; `setRawSql(sql)` takes the SQL as written; `bindValue(name, value, dataType = null)`, `bindValues(values)`; `getSql()`, `getParams(asValues = true)`; `getRawSql()` returns the SQL with every parameter written in place — what the server is asked.

## `Transaction` (port of `AbstractPdoTransaction`)

```typescript
await connection.transaction(async (db) => {
    await (await db.createCommand().insert('{{%contents}}', { name: 'Home' })).execute();
    await (await db.createCommand().insert('{{%slugs}}', { path: 'home' })).execute();
});
```

- The first level is the transaction of the server; a transaction begun in another one is a savepoint `LEVEL1`, `LEVEL2`… (`src/transaction.ts:37-55`). `connection.transaction()` inside a transaction runs its callback in a savepoint.
- By hand: `const transaction = await connection.beginTransaction()`, then `await transaction.commit()` or `await transaction.rollBack()`.
- `commit()` without an open transaction → `QueryError: Failed to commit transaction: transaction was inactive.`; `rollBack()` without one does nothing (`:62-80`, `:125-137`).
- With `setEnableSavepoint(false)`, a nested `begin()` → `NotSupportedError: Transaction not started: nested transaction not supported.`
- `isActive()` is true only while the server itself reports a transaction (`:104-106`): a statement that commits implicitly (`CREATE TABLE`) closes it.
- On a connection the server has closed: `isConnectionLost()` (`:112-114`); `commit()` → `QueryError: Failed to commit transaction: the connection was lost.`; `rollBack()` sends nothing and closes the level (`closeLostLevel()`, `:159-165`).
- `getLevel()`: `0` without a transaction, `1` in one, more in savepoints. `setIsolationLevel(level)` on the open transaction.

Because a connection is one server connection, two requests served concurrently on the same `Connection` share its transaction: give each unit of work that needs isolation its own connection, or serialise.

## Errors

`QueryError` is the base: catching it catches every error of the package; the driver error is its `cause`.

| Error | Raised when |
|---|---|
| `QueryError` | the server refuses a statement or cannot be reached, parameters do not match, commit without a transaction, a statement or a commit in a transaction whose connection was lost |
| `NotSupportedError` | an expression without a builder, what MySQL cannot do (`insertReturningPks` with a query, nested transaction without savepoint) |
| `InvalidArgumentError` | a condition with a missing operand (`Operator 'LIKE' requires two operands.`), a malformed join |
| `LogicError` | `where()` / `having()` set twice, a `Query` without a connection asked to run |
