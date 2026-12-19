# Queries

## Building a `SELECT`

```typescript
import { Query, SortDirection } from '@blackcube/nodejs-query';

const rows = await new Query(connection)
    .select(['id', 'name'])
    .from('{{%contents}}')
    .andWhere({ active: true })
    .andWhere(['like', 'name', 'home'])
    .orderBy({ dateCreate: SortDirection.DESC })
    .limit(10)
    .all();
```

`where()` sets the condition once: a second `where()` throws a `LogicError`. The condition is built with `andWhere()`
and `orWhere()`, and replaced with `setWhere()`. The format of the conditions: [conditions.md](conditions.md).

## Reading

| To read | Method |
|---|---|
| all the rows | `await query.all()` |
| the first row, `null` without one | `await query.one()` |
| the first column of the rows | `await query.column()` |
| the first column of the first row | `await query.scalar()` |
| whether there is a row | `await query.exists()` |
| the number of rows | `await query.count()` |
| an aggregate | `await query.sum('[[price]]')`, `average`, `min`, `max` |
| the rows one after the other | `for await (const row of query.each()) { ... }` |
| the rows by batches | `for await (const rows of query.batch(100)) { ... }` |

## Aliases

Where the PHP keys an array by alias, a plain object is given, alone or among the items of a list:

```typescript
new Query(connection)
    .select(['c.id', { total: 'COUNT(*)' }])
    .from({ c: '{{%contents}}' })
    .innerJoin({ t: '{{%types}}' }, { 't.id': 'c.typeId' })
    .groupBy('c.id');
```

## Keyed rows, no execution

`indexBy('id')` keys the rows: `all()` and `column()` then give a `Map` by key, in the order of the rows.
`emulateExecution()` makes a query read nothing: no row, no statement sent.
