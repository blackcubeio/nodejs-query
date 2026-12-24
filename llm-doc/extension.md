# query — Extension

## Extension points

| Class | Member | Use |
|---|---|---|
| `QueryBuilder` | `setConditionClasses(classes: Map<string, IConditionConstructor>)` (`src/query-builder.ts:726-730`) | register a condition class for an operator (upper case), a new one or in the place of a known one |
| | `setExpressionBuilders(builders: Map<IExpressionConstructor, IExpressionBuilderConstructor>)` (`:736-740`) | register the builder of an expression class: an application expression, or a subclass of `Query` to embed as a sub-query |
| | `protected defaultConditionClasses()`, `defaultExpressionBuilders()` (`:749-802`) | the registries a subclass starts from |
| `Query` | `prepare(builder: QueryBuilder): Query` (`src/query.ts:575-577`) | the query as the builder is to write it; a query of models applies there what it has deferred |
| | `async beforeExecution(): Promise<void>` (`:315-316`) | what the query awaits before it is built and run (reading a schema) |
| | `resultCallback(callback)` | turn rows into objects |
| | `protected clone()`, `connection()`, `joined()`, `normalizeSelect()`, `normalizeOrderBy()`, `normalizeExpressions()` | available to subclasses |
| `Connection` | `send(sql, params)` (public), `protected interpolated()`, `literal()` | observe or count statements (`TestConnection`, `tests/support/database-helper.ts`) |
| `Schema` | `protected isExpired()`, `clearFullName()` | |
| `ColumnFactory` | `protected static TYPE_MAP`, `CLASS_MAP` (`src/column-factory.ts:51-106`) | another class for a column type, in a subclass |
| `AbstractColumn` | `dbTypecast()`, `phpTypecast()` abstract; `protected static DEFAULT_TYPE`, `wrongType()` | a column class |
| `Command` | `protected getQueryBuilder()`, `getDataType()`, `reset()`, `statementParams()` | |

## An expression of the application

```typescript
import { EXPRESSION, type IBoundParams, type IExpression, type IExpressionBuilder, QueryBuilder } from '@blackcube/query';

export class Now implements IExpression {
    readonly [EXPRESSION] = true;
}

export class NowBuilder implements IExpressionBuilder {
    constructor(protected readonly queryBuilder: QueryBuilder) {
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        return 'NOW()';
    }
}

connection.getQueryBuilder().setExpressionBuilders(new Map([[Now, NowBuilder]]));
```

- The registry is looked up by the **class of the expression**. An expression whose class has no builder → `NotSupportedError: Expression of class <Name> can not be built in QueryBuilder` (`:601-607`).
- **A subclass of `Query` given as the value of a condition is not built until its class is registered** (measured on the build, 2026-12-09): `['in', 'id', new MyQuery(…)]` → `NotSupportedError: Expression of class MyQuery can not be built in QueryBuilder`. Register it with the builder of `Query`: `setExpressionBuilders(new Map([[MyQuery, QueryExpressionBuilder]]))`. In `from()` the subclass is built without it.
- The registration is per `QueryBuilder`, that is per `Connection`: do it where the connection is created.

## An operator of the application

A condition class with a static `fromArrayDefinition(operator: string, operands: unknown[]): IExpression` (`IConditionConstructor`, `src/query.interfaces.ts:193-200`), plus its expression builder:

```typescript
queryBuilder.setConditionClasses(new Map([['REGEXP', Regexp]]));
queryBuilder.setExpressionBuilders(new Map([[Regexp, RegexpBuilder]]));
```

An operator without a class is not an error: it is written by `Simple` as `column OPERATOR value`.

## Not extensible

| Element | Reason |
|---|---|
| the driver | `mysql2` is created inside `Connection.createDriver()` (`src/connection.ts:350-363`) with fixed options (`DRIVER_OPTIONS`, `CLIENT_FLAGS`); no other driver, no pool, no prepared statement |
| the server | MySQL and MariaDB only: the quoting, the `LIMIT` form, the upsert, the schema queries are theirs |
| DDL | no `createTable`, no migration, no statement that changes a schema |
| `Connection` private state | the driver, the transaction and the collaborators are `private`: a subclass reaches them through the public getters |
| `ARRAY OVERLAPS` | registered as an operator, without a builder on MySQL: `NotSupportedError` |
| the enums | a TypeScript enum does not extend; `join(type, …)` takes any join written as SQL (`'CROSS JOIN'`) |
