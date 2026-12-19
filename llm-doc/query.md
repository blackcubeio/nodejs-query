# query — `Query`

File: `src/query.ts` (port of `Yiisoft\Db\Query\Query`). SQL written by `src/query-builder.ts`.

```typescript
const rows = await new Query(connection)
    .select(['id', { total: 'COUNT(*)' }])
    .from({ c: '{{%contents}}' })
    .innerJoin({ t: '{{%types}}' }, { 't.id': 'c.typeId' })
    .andWhere({ 'c.active': true })
    .andWhere(['like', 'c.name', 'home'])
    .orderBy({ dateCreate: SortDirection.DESC })
    .limit(10)
    .all();
```

`new Query(connection)`; without a connection a query only builds a SQL, and running it throws `LogicError: The query has no connection: it builds a SQL, it cannot be run.` (`:711-713`). Every clause method returns `this`.

## Keyed lists: the one PHP array, in JavaScript

Where PHP writes `['id', 'total' => 'COUNT(*)']`, give a list whose keyed entries are plain objects (`keyedList()`, `src/keyed-list.ts:26-43`):

| PHP | Here |
|---|---|
| `['id', 'name']` | `['id', 'name']` or `'id, name'` |
| `['total' => 'COUNT(*)']` | `{ total: 'COUNT(*)' }` |
| `['id', 'total' => 'COUNT(*)']` | `['id', { total: 'COUNT(*)' }]` |
| `['c' => '{{%contents}}']` | `{ c: '{{%contents}}' }` |
| `['left' => SORT_DESC]` | `{ left: SortDirection.DESC }` |

## Clauses

| Method | Accepts | SQL (measured on the build, 2026-12-09) |
|---|---|---|
| `select(columns, option = null)`, `addSelect(columns)` | `'id, name AS n'`, a list, `{ alias: sql }`, an expression, a sub-query; nothing selected is `*`; `option` follows `SELECT` | ``SELECT `id`, `name` AS `n` `` |
| `distinct(value = true)` | | `SELECT DISTINCT …` |
| `from(tables)` | `'{{%a}}, {{%b}} b'`, `{ alias: table }`, `{ alias: subQuery }`, an expression | ``FROM `bc_a`, `bc_b` `b` ``; ``FROM (SELECT …) `s` `` |
| `innerJoin(table, on = '', params = {})`, `leftJoin`, `rightJoin`, `join(type, table, on, params)` | `table` as `from()`; `on` a condition | ``INNER JOIN `b` ON (`b`.`aId` = `a`.`id`) AND (`b`.`active` = TRUE)`` |
| `where(condition, params = {})`, `andWhere`, `orWhere`, `setWhere` | a condition (`conditions.md`) | |
| `groupBy(columns)` | `'a, b'`, a list, an expression | ``GROUP BY `a`, `b` `` |
| `having(condition, params = {})`, `andHaving`, `orHaving`, `setHaving` | a condition | |
| `orderBy(columns)`, `addOrderBy(columns)` | `'left DESC, name'`, `{ column: SortDirection }`, an expression, a list of expressions | ``ORDER BY `left` DESC, `name` `` |
| `limit(n)`, `offset(n)` | a whole number >= 0, an expression, `null` | `LIMIT 3 OFFSET 6`; an offset alone: `LIMIT 5, 18446744073709551615` |
| `union(query \| sql, all = false)` | | `(SELECT …) UNION ALL ( SELECT … )` |
| `params(params)`, `addParams(params)` | the parameters of the SQL strings of the query | |

- **In the hash `on` of a join, a string value is a column name**, not a text: `{ 't.id': 'c.typeId' }` → `` `t`.`id` = `c`.`typeId` `` (it becomes a `ColumnName`). In a `where` hash a string value is a bound text.
- A join given as a SQL string is written as is: `leftJoin('b bb', 'bb.aId = a.id')` → `` LEFT JOIN `b` `bb` ON bb.aId = a.id ``. Write `[[bb.aId]] = [[a.id]]` to have the names quoted.
- `where()` and `having()` throw `LogicError` when one is already set (`:449-451`, `:676-678`). `andWhere()` on a query without a condition sets it; a chain of `andWhere()` gives one `AND` of all operands; `orWhere()` wraps what is there: `((a) AND (b)) OR (c)`.
- `addSelect()` replaces a column or an alias already selected, in its place; `addOrderBy()` gives a column already sorted its new direction, in its place (`:133-143`, `:170-178`).

## Reads

All asynchronous but `each()` and `batch()`, which return what is iterated with `for await`.

| Method | Returns |
|---|---|
| `all<T = IRow>()` | `T[]`; a `Map<string \| number, T>` when the query has an `indexBy()` (`:184-192`) |
| `one<T = IRow>()` | the first row, `null` without one (`:522-533`) |
| `column()` | the first column of the rows: a list, or a `Map` by key with `indexBy()` (`:234-259`) |
| `scalar()` | the first column of the first row; `null` for `NULL`; **`false`** without a row (`:596-604`) |
| `exists()` | `boolean`, through `SELECT EXISTS(…)` (`:330-342`) |
| `count(sql = '*')` | `number`; its digits in a `string` past 2^53 (`:266-277`) |
| `sum(sql)`, `average(sql)`, `min(sql)`, `max(sql)` | `number \| string \| null` as the server gives it (`DECIMAL` sums come as strings); `null` when it is no number |
| `each<T = IRow>()` | a `DataReader<T>`: `for await (const row of query.each())` |
| `batch(batchSize = 100)` | a `BatchQueryResult`: `for await (const rows of query.batch(100))` |
| `createCommand()` | the `Command` with the SQL built now and its parameters |

- `indexBy(column | (row) => key)`: `all()` and `column()` return a `Map` in the order of the rows; iterate it with `for … of map` or `[...map.values()]`, do not index it with `[]`. With a column name and one selected column, `column()` adds the index column to the select.
- `emulateExecution()`: the query sends nothing and gives no row — `all()` `[]`, `one()` `null`, `scalar()` `null`, `exists()` `false`. Use it where the PHP code does, when a condition is known to match nothing.
- `resultCallback(callback: (rows: IRow[]) => unknown[] | Promise<unknown[]>)`: turns the rows into what the query gives; it receives the rows together and returns as many results in the same order. `@blackcube/nodejs-active-record` builds its models with it.
- `aggregate` arguments are SQL: `sum('[[price]]')`.

## Sub-queries

A `Query` is an expression (`readonly [EXPRESSION] = true`, `readonly [QUERY] = true`, `:99-102`): give it where a table, a column or a condition value takes one.

```typescript
const tagged = new Query(connection).select('contentId').from('{{%contents_tags}}').andWhere({ tagId: 4 });

new Query(connection).from('{{%contents}}').andWhere(['in', 'id', tagged]);      // `id` IN (SELECT `contentId` FROM …)
new Query(connection).from({ s: tagged });                                        // FROM (SELECT …) `s`
new Query(connection).from('{{%contents}}').andWhere(['exists', tagged]);         // EXISTS (SELECT …)
```

Its parameters join the ones of the outer SQL. A class that extends `Query` needs its builder registered to be the value of a condition: see `extension.md`.

## Getters

`getSelect()`, `getFrom()`, `getJoins()`, `getWhere()`, `getGroupBy()`, `getHaving()`, `getOrderBy()`, `getLimit()`, `getOffset()`, `getUnions()`, `getParams()`, `getIndexBy()`, `getDistinct()`, `getSelectOption()`, `getResultCallback()`, `getTablesUsedInFrom()` (a `Map` alias → table), `shouldEmulateExecution()`. `select`, `from` and `orderBy` come back as `Map`s (`IKeyedList`).
