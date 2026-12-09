# query — Conditions and expressions

Files: `src/conditions/*.ts` (the condition classes), `src/conditions/builders/*.ts` (their SQL), `src/query-builder.ts` (`buildCondition()`, `:199-228`; operator registry, `:749-772`), `src/expression.ts`.

Every SQL below was measured on the build on 2026-12-09, with `new QueryBuilder(new Quoter('bc_')).buildCondition(condition, params)`.

## Formats (`ICondition`, `src/query.interfaces.ts:33-51`)

| Format | Example |
|---|---|
| hash | `{ id: 12, active: true }` |
| operator | `['like', 'name', 'home']` — the operator first, any case |
| SQL string, with its parameters as the next argument | `andWhere('[[level]] > :min', { ':min': 2 })` |
| expression | `new Expression('LOWER([[name]]) = :n', { ':n': 'x' })` |

An empty condition (`{}`, `''`, `null`) writes nothing.

## Hash

| Condition | SQL | Bound |
|---|---|---|
| `{ id: 12, active: true }` | `` (`id` = 12) AND (`active` = TRUE) `` | |
| `{ name: 'x', price: 1.5 }` | `` (`name` = :qp0) AND (`price` = 1.5) `` | `:qp0` = `x` |
| `{ parentId: null }` | `` `parentId` IS NULL `` | |
| `{ id: [1, 2, 3] }` | `` `id` IN (1, 2, 3) `` | |
| `{ name: ['a', 'b'] }` | `` `name` IN (:qp0, :qp1) `` | `a`, `b` |
| `{ id: [] }` | `0=1` | |
| `{ id: subQuery }` | `` `id` IN (SELECT …) `` | |
| `{ dateCreate: new Expression('NOW()') }` | `` `dateCreate` = NOW() `` | |
| `{ 'c.id': new ColumnName('t.id') }` | `` `c`.`id` = `t`.`id` `` | |

## Operators

| Condition | SQL | Bound |
|---|---|---|
| `['and', 'a = 1', { b: true }, ['>', 'c', 1.5]]` | `` (a = 1) AND (`b` = TRUE) AND (`c` > 1.5) `` | |
| `['or', { id: 1 }, { id: 2 }]` | `` (`id` = 1) OR (`id` = 2) `` | |
| `['not', { active: true }]` | `` `active` <> TRUE `` | |
| `['not', { id: [1, 2] }]` | `` `id` NOT IN (1, 2) `` | |
| `['not', { a: null }]` | `` `a` IS NOT NULL `` | |
| `['not', ['like', 'n', 'a']]` | `` `n` NOT LIKE :qp0 `` | `%a%` |
| `['not', ['and', { a: 1 }, { b: 2 }]]` | `` NOT ((`a` = 1) AND (`b` = 2)) `` | |
| `['=', 'a', null]`, `['!=', 'a', null]` | `` `a` IS NULL ``, `` `a` IS NOT NULL `` | |
| `['<>', 'a', 3]`, `['>=', 'level', 2]` (`=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`) | `` `a` <> 3 ``, `` `level` >= 2 `` | |
| `['between', 'level', 1, 3]`, `['not between', 'l', 1, 2]` | `` `level` BETWEEN :qp0 AND :qp1 `` | `1`, `3`: the bounds are always bound |
| `['in', 'id', [1, 2]]`, `['not in', 'id', [1, 2]]` | `` `id` IN (1, 2) ``, `` `id` NOT IN (1, 2) `` | |
| `['in', 'id', []]` | `0=1` | |
| `['not in', 'id', []]` | nothing: no condition | |
| `['in', 'id', [1, null]]` | `` `id`=1 OR `id` IS NULL `` | |
| `['in', ['a', 'b'], [{ a: 1, b: 2 }, { a: 3, b: 4 }]]` | `` (`a`, `b`) IN ((1, 2), (3, 4)) `` | |
| `['in', 'id', subQuery]` | `` `id` IN (SELECT …) `` | |
| `['exists', subQuery]`, `['not exists', subQuery]` | `EXISTS (SELECT …)`, `NOT EXISTS (SELECT …)` | |
| `['json overlaps', 'tags', [1, 2]]` | `` JSON_OVERLAPS(`tags`, :qp0) `` | `[1,2]` |
| `['array overlaps', …]` | throws `NotSupportedError`: MySQL has no array type | |
| an operator not in the registry: `['regexp', 'a', 'x']` | `` `a` REGEXP :qp0 ``: column, operator in upper case, value (`Simple`) | `x` |

## `LIKE`

`['like', column, value, options?]`; `options` is `ILikeOptions` (`src/query.interfaces.ts:173-182`) — the named keys of the PHP condition.

| Condition | SQL | Bound |
|---|---|---|
| `['like', 'name', 'home']` | `` `name` LIKE :qp0 `` | `%home%` |
| `['like', 'name', '50%_a']` | same | `%50\%\_a%`: `%`, `_`, `\` of the value are escaped |
| `[…, { mode: LikeMode.STARTS_WITH }]` | same | `blog/%` |
| `[…, { mode: LikeMode.ENDS_WITH }]` | same | `%a` |
| `['like', 'name', 'a%b', { mode: LikeMode.CUSTOM }]` | same | `a\%b`: no wildcard added, value still escaped |
| `['like', 'path', 'blog/%', { escape: false }]` | same | `%blog/%%`: value left as is, wildcards still added by the mode |
| `[…, { caseSensitive: true }]` | `` BINARY `name` LIKE :qp0 `` | |
| `['like', 'name', ['a', 'b']]` | `` `name` LIKE :qp0 AND `name` LIKE :qp1 `` | `%a%`, `%b%` |
| `[…, ['a', 'b'], { conjunction: LikeConjunction.OR }]` | `… OR …` | |
| `['like', 'name', []]` | `0=1` | |
| `['not like', 'name', 'a']` | `` `name` NOT LIKE :qp0 `` | |

A pattern written by hand goes with **both** `{ mode: LikeMode.CUSTOM, escape: false }`.

## What is bound, what is written

- In a condition, a **string** value is bound under `:qp0`, `:qp1`… in order; an integer, a `bigint`, a float (through `phpFloat()`: `1.0E+25`), a boolean (`TRUE` / `FALSE`) and `null` are written in the SQL. `BETWEEN` binds its two bounds whatever their type.
- The names of a hash and the column of an operator are quoted (`c.id` → `` `c`.`id` ``). **A SQL string is written as it is** — `'a = 1'` stays `a = 1`; its `{{%table}}` and `[[column]]` are quoted later, by `Command.setSql()`.
- A value that is neither of those types (a `Date`, an object) is bound as it is and then written with its `toString()`: convert it before (`connection.md`).
- Never build a condition by concatenating a value into a SQL string: use the hash or operator format, or a parameter (`'[[level]] > :min'`, `{ ':min': 2 }`).

## Errors

`InvalidArgumentError`, with the message of `yiisoft/db`: `Operator 'LIKE' requires two operands.`, `Operator 'BETWEEN' requires three operands.`, `Operator 'IN' requires values to be iterable or QueryInterface.`, `Sub-query for EXISTS operator must be a Query object.`, `Operator 'NOT' requires exactly one operand.`, `Condition array must have string keys.`

## Expressions (`src/expression.ts`)

| Class | Written as |
|---|---|
| `new Expression(sql, params = {})` | the SQL as it is, never quoted nor escaped; its parameters join the ones of the outer SQL, a name already taken is renamed |
| `new Param(value, DataType)` | a bound value with its type |
| `new ColumnName(name)` | the quoted column name |
| `new JsonValue(value, type = null)` | the value encoded as JSON (what `JsonColumn.dbTypecast()` returns) |
| `new ArrayValue(value, type = null)` | a list as a JSON array |
| a `Query` | a sub-query between parentheses |

`isExpression(value)` and `isQuery(value)` test the symbol marks; write an expression class with `readonly [EXPRESSION] = true` and register its builder (`extension.md`).
