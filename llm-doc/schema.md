# query — Schema, columns, types

Files: `src/schema.ts` (port of `Yiisoft\Db\Mysql\Schema`), `src/table-schema.ts`, `src/column.ts`, `src/column-factory.ts`, `src/column-definition-parser.ts`.

## `Schema`

One per connection: `connection.getSchema()`. `connection.getTableSchema(name, refresh)` is a shortcut to it.

| Method | Returns |
|---|---|
| `getTableSchema(name: string, refresh = false)` | `Promise<TableSchema \| null>`; `null` when the table does not exist (`:134-153`) |
| `getTableIndexes(name, refresh = false)` | `Promise<Map<string, IIndex>>` by index name |
| `getTablePrimaryKey(name, refresh = false)` | `Promise<IIndex \| null>` |
| `getTableUniques(name, refresh = false)` | `Promise<Map<string, IIndex>>`: the unique indexes, the primary key among them |
| `getCachedTableSchema(name)` | the schema as last read, **synchronously**, whatever its age; `null` when it was never read (`:96-98`) |
| `getCacheDuration()`, `setCacheDuration(seconds \| null)` | 3600 by default; `null` never expires (`:78`, `:190-194`) |
| `refresh()`, `refreshTableSchema(name)` | forget everything, or one table |

- `name` is written with or without the Yii notation: `'{{%contents}}'` and `'bc_contents'` are the same table.
- What was read is kept **in the memory of this `Schema`**, for the cache duration; a table that does not exist is asked again at every call (`:60-64`). Two connections do not share it. After a `CREATE` / `ALTER TABLE` done outside, call `refreshTableSchema()` or pass `refresh = true`.
- It reads `INFORMATION_SCHEMA.COLUMNS` and `information_schema.STATISTICS` of the current database, or of the schema named in `db.table`.
- `IIndex`: `name`, `columnNames` (in order), `isUnique`, `isPrimaryKey` (`src/query.interfaces.ts:200-207`).

## `TableSchema`

| Method | Returns |
|---|---|
| `getColumn(name)` | `AbstractColumn \| null` |
| `getColumns()` | `Map<string, AbstractColumn>` in the order of the table |
| `getColumnNames()` | `string[]` |
| `getPrimaryKey()` | `string[]`, the column names of the primary key |
| `getIndexes()`, `getUniques()` | `Map<string, IIndex>` |
| `getName()`, `getSchemaName()`, `getFullName()` | the name parts |
| `getSequenceName()` | an empty string for a primary key the server increments, `null` without one (`src/table-schema.ts:111-116`) |

## Columns

`AbstractColumn` (`src/column.ts:104-241`) holds what the server tells of a column and converts values both ways. The names are the ones of PHP:

| Method | Direction |
|---|---|
| `dbTypecast(value)` | application → server: the value as the SQL takes it for the column; an expression comes back as it is; throws `InvalidArgumentError` (`Wrong <type> value for <column type> column.`) for a value the column cannot take |
| `phpTypecast(value)` | server → application: what the driver returned, with the type PHP gives it |

Read accessors: `getName()`, `getType()` (a `ColumnType`), `getDbType()` (`int`, `varchar`…), `getSize()`, `getScale()`, `getDefaultValue()` (converted; an `Expression` for `CURRENT_TIMESTAMP`), `getComment()`, `getExtra()`, `getCheck()`, `isPrimaryKey()`, `isAutoIncrement()`, `isUnique()`, `isUnsigned()`, `isNotNull()` (`null` when unknown), `isComputed()`.

Class by server type (`ColumnFactory.TYPE_MAP` and `CLASS_MAP`, `src/column-factory.ts:51-106`):

| Server type | Class | From a command | Through `phpTypecast()` |
|---|---|---|---|
| `TINYINT`, `SMALLINT`, `MEDIUMINT`, `INT`, `YEAR` | `IntegerColumn` | `number` | `number` |
| `BIGINT` | `IntegerColumn` | `number`; its digits in a `string` past 2^53 | the same |
| `BIGINT UNSIGNED` | `BigIntColumn` | `number`; a `string` past 2^53 | `string`, always |
| `DECIMAL`, `NUMERIC` | `StringColumn` | `string` | `string` |
| `FLOAT`, `DOUBLE`, `REAL` | `DoubleColumn` | `number` | `number` |
| `CHAR`, `VARCHAR`, `TEXT` family | `StringColumn` | `string` | `string` |
| `ENUM` | `EnumColumn` | `string` | `string` |
| `DATETIME`, `TIMESTAMP`, `DATE`, `TIME` | `DateTimeColumn` | `string` | `Date` |
| `JSON` (MariaDB: a `LONGTEXT` with a `json_valid` check) | `JsonColumn` | `string` | the decoded value |
| `BINARY`, `VARBINARY`, `BLOB` family | `BinaryColumn` | `Buffer` | `Buffer` |
| `BIT(1)` | `BooleanColumn` | `Buffer` | `boolean` |
| `BIT(n)` | `BitColumn` | `Buffer` | `number` |

A type not in the map is a `StringColumn`.

```typescript
const table = await connection.getTableSchema('{{%contents}}');
const row = await connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = 12').queryOne();

table.getColumn('dateCreate').phpTypecast(row.dateCreate);   // a Date
table.getColumn('dateCreate').dbTypecast(new Date());        // the text the server takes: 'YYYY-MM-DD HH:MM:SS', in UTC for a DATETIME
```

## Dates (`DateTimeColumn`, `src/column.ts:632-737`)

- Read: a `DATETIME` as UTC; a `TIMESTAMP` in the time zone of the session; a `DATE` at midnight UTC; a `TIME` on the current day. A `Date` holds milliseconds: the microseconds of a `DATETIME(6)` are cut.
- Written: a `Date`; a count of seconds since the epoch (a number, or a string that holds one); a string the server or ISO 8601 writes (`2026-11-28 10:20:30`, `2026-11-28T10:20:30+02:00`), read as UTC without an offset. Any other string goes to the server as it is.
- A value that is no date → `InvalidArgumentError: Wrong date value for datetime column.`; a time zone other than UTC or an offset `+02:00` → `InvalidArgumentError: Unsupported time zone …`.

## JSON (`JsonColumn`, `:592-630`)

- Written: `dbTypecast(value)` wraps the value in a `JsonValue`, encoded when the SQL is built; `null` stays `NULL`.
- Read: `phpTypecast(string)` is `JSON.parse()`; a string that is not a JSON → `InvalidArgumentError`.
- To rewrite a stored JSON exactly as PHP would, use `phpJsonMembers()` / `phpJsonEncode()` of `@blackcube/nodejs-php-compat` on the raw string of the command.

## Who converts

| Path | Conversion |
|---|---|
| `Command.insert()`, `update()`, `upsert()`, `insertBatch()` | `dbTypecast()` by the column of each value: done by the package |
| `Command.query*()`, `Query.all()`… | none: raw values of the driver |
| a condition, a bound parameter | none: by JavaScript type (`conditions.md`) |
| `@blackcube/nodejs-active-record` models | both ways, by the package above |
