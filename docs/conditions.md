# Conditions

The format is the one of Yii: a hash, an operator list, a SQL with its parameters, or an expression.

| Condition | SQL |
|---|---|
| `{ id: 12, active: true }` | `` (`id` = 12) AND (`active` = TRUE) `` |
| `{ id: [1, 2, 3] }` | `` `id` IN (1, 2, 3) `` |
| `{ parentId: null }` | `` `parentId` IS NULL `` |
| `['>=', 'level', 2]` | `` `level` >= 2 `` |
| `['like', 'name', 'home']` | `` `name` LIKE :qp0 `` with `%home%` |
| `['like', 'path', 'blog/', { mode: LikeMode.STARTS_WITH }]` | `` `path` LIKE :qp0 `` with `blog/%` |
| `['between', 'level', 1, 3]` | `` `level` BETWEEN :qp0 AND :qp1 `` with `1` and `3` |
| `['in', 'id', subQuery]` | `` `id` IN (SELECT ...) `` |
| `['exists', subQuery]` | `EXISTS (SELECT ...)` |
| `['or', { id: 1 }, { id: 2 }]` | `` (`id` = 1) OR (`id` = 2) `` |
| `['not', { active: true }]` | `` `active` <> TRUE `` |
| `'[[level]] > :min'` with `{ ':min': 2 }` | `` `level` > :min `` |
| `new Expression('LOWER([[name]]) = :n', { ':n': 'x' })` | as it is written |

## What is bound, what is written

As in the PHP, a string given as the value of a condition is bound, under `:qp0`, `:qp1`...; an integer, a float, a
boolean and `null` are written in the SQL. A float is written as the PHP writes it, with 14 significant digits.

In the `ON` of a join, a hash compares columns: a string is the name of a column, as in the PHP.
`innerJoin({ t: '{{%types}}' }, { 't.id': 'c.typeId' })` gives `` ON `t`.`id` = `c`.`typeId` ``, where the `WHERE`
of a query would bind `'c.typeId'` as a value.

## Errors

A condition with a missing operand throws an `InvalidArgumentError`, with the message of `yiisoft/db`:
`Operator 'LIKE' requires two operands.`, `Operator 'BETWEEN' requires three operands.`.
