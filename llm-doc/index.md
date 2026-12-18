# @blackcube/nodejs-query — LLM index

**Role:** the query system of Blackcube for Node, on MySQL and MariaDB: one connection, a query builder, commands, transactions, the schema of the tables and the conversion of the values by column. It is the port of what the Blackcube PHP packages use of `yiisoft/db` and `yiisoft/db-mysql`: the same method names, the same condition format, the same SQL, so that a database written by PHP is read by Node and the other way round. No framework; the driver is `mysql2` and stays inside `Connection`.

## Package card

| | |
|---|---|
| Package | `@blackcube/nodejs-query` (`package.json:2`), `1.0.0-beta01` |
| Entry | `src/index.ts`: 87 runtime exports plus types; the package root is the only entry (`package.json:11-17`) |
| Connection | `Connection`, `Command`, `Transaction`, `DataReader`, `BatchQueryResult`, `ServerInfo` |
| Query | `Query`, `QueryBuilder`, `DMLQueryBuilder`, `Quoter`, `SqlParser`, `keyedList` |
| Expressions | `Expression`, `Param`, `ColumnName`, `JsonValue`, `ArrayValue`, and one builder per class (`ExpressionBuilder`…); marks `EXPRESSION`, `QUERY`; guards `isExpression`, `isQuery` |
| Conditions | `conditions/*`: `AndX`, `OrX`, `Not`, `Equals`…`LessThanOrEqual`, `Between`, `In`, `Like`, `Exists`, `JsonOverlaps`, `ArrayOverlaps`, `Simple` and their `Not*` forms; one builder per family in `conditions/builders/*` |
| Schema | `Schema`, `TableSchema`, `ColumnFactory`, `ColumnDefinitionParser`, `AbstractColumn` and its ten classes |
| Enums | `SortDirection`, `LikeMode`, `LikeConjunction`, `JoinType`, `DataType`, `ColumnType` (`src/query.enums.ts`) |
| Errors | `QueryError`, and `NotSupportedError`, `InvalidArgumentError`, `LogicError` that extend it (`src/query.errors.ts`) |
| Requires | `@blackcube/nodejs-php-compat` ^1.0.0-beta04, `mysql2` ^3.24.6 (`package.json:21-24`); ES2022 |
| Formats | ES module `dist/index.es.js`, CommonJS `dist/index.cjs`, declarations `dist/types/index.d.ts` |
| PHP counterpart | `yiisoft/db` and `yiisoft/db-mysql`, for the part the Blackcube PHP packages call |
| License | BSD-3-Clause |

## Rules

- **Everything that reaches the server is asynchronous**: the reads of a `Query` and of a `Command`, `execute()`, the transactions, the schema — and also the `Command` methods that *build* an `INSERT`, an `UPDATE` or an upsert, because they read the schema of the table to convert the values (`src/command.ts:135`, `:268`, `:281`). `await` the builder, then `await` its `execute()`.
- **One connection, one statement at a time.** A `Connection` is one connection to the server, as the PDO of PHP: statements run one after the other and a transaction holds for all of them (`src/connection.ts:51-63`). It opens at its first statement (`open()`, `:251-259`) and opens again after `close()`.
- **Names are written in the Yii notation**: `{{%table}}` is the table with the prefix of the connection, `[[column]]` a column. `Command.setSql()` quotes them (`src/command.ts:254-259`); the SQL returned by `QueryBuilder.build()` still holds them.
- **Conditions are in the Yii format**: a hash `{ column: value }`, an operator list `['like', 'name', 'x']`, a SQL string with its parameters, or an expression (`ICondition`, `src/query.interfaces.ts:51`).
- **`where()` and `having()` are set once.** A second `where()` throws `LogicError` (`src/query.ts:676-678`): build with `andWhere()` / `orWhere()`, replace with `setWhere()`.
- **Where PHP keys an array, a plain object is given**; where PHP returns an array keyed by `indexBy()`, a `Map` is returned (`IKeyedList`, `src/keyed-list.ts:13`).
- **A string value of a condition is bound** (`:qp0`, `:qp1`…); an integer, a float, a boolean and `null` are written in the SQL; a float is written by `phpFloat()` of `@blackcube/nodejs-php-compat`.
- **A command returns the values as the server writes them** (dates and JSON as strings, a `BIGINT` past 2^53 as a string of digits; `DRIVER_OPTIONS`, `src/connection.ts:39-43`). The column of the schema converts: `phpTypecast()` towards the application, `dbTypecast()` towards the server.
- An expression and a query are recognised by a registered symbol (`EXPRESSION`, `QUERY`), not by `instanceof`: it works across the ES module and the CommonJS build (`src/query.interfaces.ts:15`, `:117`).
- MySQL and MariaDB only. No migration, no DDL builder, no profiler.

## Parts

| File | Content | Read when |
|---|---|---|
| `connection.md` | `Connection`, how a statement is sent, `Command` (reads, writes, raw SQL), `Transaction` and savepoints, errors. | before running a SQL or opening a transaction |
| `query.md` | `Query`: clauses, the keyed-list shapes, reads (`all`, `one`, `column`, `scalar`, `exists`, `count`, `each`, `batch`), `indexBy`, `emulateExecution`, sub-queries. | before building a `SELECT` |
| `conditions.md` | The three condition formats, every operator and its SQL, binding rules, `LIKE` options, expressions. | before writing a condition |
| `schema.md` | `Schema` and its memory, `TableSchema`, the column classes, `dbTypecast` / `phpTypecast`, the type table. | before reading or writing a typed value |
| `integration.md` | Installation, connection options, build, tests with and without a database, fixtures. | before plugging the package in |
| `extension.md` | Adding an operator, an expression builder, subclassing `Query` and `Connection`; what does not extend. | before extending |
