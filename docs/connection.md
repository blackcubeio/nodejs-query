# Connection, commands, transactions

## The names in a SQL

A SQL is written with the names in the notation of Yii: `{{%contents}}` is the table `contents` with the prefix of the
connection, `[[name]]` is a column. They are quoted when the SQL is built.

## Commands

```typescript
const command = connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 });

await command.queryOne();      // a row, or null
await command.queryAll();      // the rows
await command.queryColumn();   // the first column of the rows
await command.queryScalar();   // the first column of the first row, false without a row
command.getRawSql();           // SELECT * FROM `bc_contents` WHERE `id` = 12
```

A command gives the values as the server writes them: see [schema.md](schema.md) for the types, and for the column
that converts them.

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

When the server closes the connection while a transaction is open, the server rolls the transaction back and the
statements that follow are refused (`QueryError`) until the transaction is rolled back: nothing of it is written
out of a transaction. `connection.transaction()` rolls it back for its callback.

## Errors

`QueryError` is the parent of the three others: catching it catches every error of the package. The error of the
driver, when there is one, is its `cause`.

| Error | When |
|---|---|
| `QueryError` | the server refuses a statement or cannot be reached, the parameters do not match, a commit without a transaction, a statement in a transaction whose connection was lost |
| `NotSupportedError` | an expression without a builder, what MySQL cannot do (`insertReturningPks` with a query, a nested transaction without a savepoint) |
| `InvalidArgumentError` | a condition with a missing operand (`Operator 'LIKE' requires two operands.`), a malformed join |
| `LogicError` | `where()` or `having()` set twice, a `Query` without a connection asked to run |
