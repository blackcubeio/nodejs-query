# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [1.0.2] - 2026-12-27

### Fixed

- `Connection`: a connection the server has closed — one that stayed idle past `wait_timeout`, a restart — opens
  again at the next statement. It was kept, and every statement failed with `Can't add new command when connection is
  in closed state` until the process was restarted.
- `Transaction`: when the server closes the connection while a transaction is open, the statements that follow are
  refused until the transaction is rolled back, and `commit()` throws.

## [1.0.1] - 2026-12-24

### Fixed

- `Connection`: statements sent together before the connection is open wait for the same one. Each opened its own, and
  only the last was ever closed.
- `Connection`: the option `timezone`, the time zone of the session. Without it, the one of the server, as before.

## [1.0.0] - 2026-12-19

Initial release.

- The port of what the PHP packages of Blackcube use of `yiisoft/db` and `yiisoft/db-mysql`, on MySQL and MariaDB:
  the same method names, the same format of conditions, the same SQL.
- `Connection`: one connection to the server, opened at its first statement; the names of Yii (`{{%table}}`,
  `[[column]]`) quoted with the prefix of the connection.
- `Command`: `queryAll`, `queryOne`, `queryColumn`, `queryScalar`, `execute`, `getRawSql`; `insert`, `insertBatch`,
  `insertReturningPks`, `update`, `upsert`, `upsertReturning`, `upsertReturningPks`, `delete`, the values converted
  by their column.
- `Query`: the clauses of a `SELECT`, `all`, `one`, `column`, `scalar`, `exists`, `count`, `sum`, `average`, `min`,
  `max`, `each`, `batch`, `indexBy`, `emulateExecution`, the sub-queries.
- The conditions of Yii: hash, operators, SQL with its parameters, expressions.
- Transactions: `transaction(callback)`, `beginTransaction()`, savepoints.
- The schema of a table and its columns: `phpTypecast`, `dbTypecast`, the types the PHP gives.
- Errors: `QueryError`, `NotSupportedError`, `InvalidArgumentError`, `LogicError`.
- Documentation: `docs/` for developers, `llm-doc/` for LLMs, shipped in the package.
- Tested against what the PHP gave for the same calls, from the measurements of `tests/support/fixtures`.
