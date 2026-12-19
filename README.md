# @blackcube/nodejs-query

The query system of Blackcube for Node, on MySQL and MariaDB: a connection, a query builder, commands, transactions
and the schema of the tables. It is the port of what the PHP packages of Blackcube use of `yiisoft/db` and
`yiisoft/db-mysql`: the same method names, the same format of conditions, the same SQL. A database written by the PHP
is read by Node, and the other way round. No framework; the driver is `mysql2`.

Documentation: [docs/](docs/index.md) for developers, [llm-doc/](llm-doc/index.md) for LLMs — both shipped in the
package.

## Installation

```bash
npm install @blackcube/nodejs-query
```

## Usage

```typescript
import { Connection, Query, SortDirection } from '@blackcube/nodejs-query';

const connection = new Connection({ url: 'mysql://login:password@127.0.0.1:3306/blackcube', tablePrefix: 'bc_' });

const rows = await new Query(connection)
    .select(['id', 'name'])
    .from('{{%contents}}')
    .andWhere({ active: true })
    .andWhere(['like', 'name', 'home'])
    .orderBy({ dateCreate: SortDirection.DESC })
    .limit(10)
    .all();

await connection.close();
```

| Topic | | |
|---|---|---|
| Connection, commands, writing, transactions | `Connection`, `Command`, `Transaction` | [docs/connection.md](docs/connection.md) |
| Queries | `Query`: `all`, `one`, `column`, `scalar`, `exists`, `count`, `each`, `batch` | [docs/query.md](docs/query.md) |
| Conditions | the format of Yii, and the SQL it gives | [docs/conditions.md](docs/conditions.md) |
| Schema and types | `getTableSchema()`, the columns, `phpTypecast`, `dbTypecast` | [docs/schema.md](docs/schema.md) |

The errors: `QueryError`, and `NotSupportedError`, `InvalidArgumentError`, `LogicError` that extend it.

## Tests

`npm test`: every case replays what the PHP gave for the same call, from the measurements of
`tests/support/fixtures`. The cases that read and write a database need one, see
[docs/installation.md](docs/installation.md).

## License

BSD-3-Clause, see [LICENSE.md](LICENSE.md).
