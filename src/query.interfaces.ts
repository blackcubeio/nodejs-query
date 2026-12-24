/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { QueryBuilder } from './query-builder';
import type { LikeConjunction, LikeMode } from './query.enums';

/**
 * The mark of an expression. `Yiisoft\Db\Expression\ExpressionInterface` is an empty interface the PHP tests with
 * `instanceof`; an interface does not exist at run time here, so an expression carries this key. It is a registered
 * symbol: the same one from the ES module and from the CommonJS build of the package.
 */
export const EXPRESSION: unique symbol = Symbol.for('@blackcube/query.expression');

/**
 * What is built into the SQL instead of being bound or quoted as a value: a raw expression, a condition, a query used
 * as a sub-query (`Yiisoft\Db\Expression\ExpressionInterface`).
 *
 *     class Now implements IExpression {
 *         readonly [EXPRESSION] = true;
 *     }
 */
export interface IExpression {
    readonly [EXPRESSION]: true;
}

/**
 * The parameters of a SQL: by name (`{ ':id': 12 }`, `{ id: 12 }`) or in a list for the `?` placeholders — the
 * `ParamsType` of `ConnectionInterface.php`.
 */
export type IParams = Record<string, unknown> | unknown[];

/**
 * A condition in hash format: `{ title: 'x', active: true }` — every column equals its value, a list or a sub-query
 * as a value makes an `IN`.
 */
export type IHashCondition = { [column: string]: unknown };

/**
 * A condition in operator format: `['like', 'title', 'x']`, `['or', { id: 1 }, { id: 2 }]`,
 * `['not', { active: true }]` — the operator first, its operands after.
 */
export type IOperatorCondition = [operator: string, ...operands: unknown[]];

/**
 * What `where()`, `andWhere()`, `having()` and the `on` of a join take, in the format of Yii: a hash, an operator, a
 * SQL string with its parameters, an expression.
 */
export type ICondition = IHashCondition | IOperatorCondition | IExpression | string;

/**
 * How to reach the MySQL or MariaDB server, and the table prefix of the connection.
 *
 *     { url: 'mysql://login:password@127.0.0.1:3306/blackcube', tablePrefix: 'bc_' }
 */
export interface IConnectionOptions {
    /**
     * `mysql://login:password@host:port/databaseName`. A login or a password with reserved characters is
     * percent-encoded. The options of the driver go in the query string (`?charset=utf8mb4_general_ci`); the charset
     * is utf8mb4 when absent.
     */
    url: string;
    /** What `%` stands for in `{{%table}}`, empty when absent. */
    tablePrefix?: string;
    /**
     * The time zone of the session, the one `NOW()` is read in: an offset (`+00:00`), or a name the server knows
     * (`Europe/Paris`). The one of the server when absent.
     */
    timezone?: string;
}

/**
 * The parts of a table name: `db.user` → `{ schemaName: 'db', name: 'user' }`.
 */
export interface ITableNameParts {
    schemaName?: string;
    name: string;
}

/**
 * The parameters a SQL under construction has bound so far, by name — the `array &$params` the PHP passes from one
 * builder to the next. Every builder adds its own to the same object. The values of a list are held under their
 * index.
 */
export type IBoundParams = Record<string, unknown>;

/**
 * What writes an expression of one class into the SQL (`Yiisoft\Db\Expression\ExpressionBuilderInterface`).
 */
export interface IExpressionBuilder {
    /**
     * @param params the parameters bound so far, the ones of the expression are added to them
     * @returns the SQL of the expression
     */
    build(expression: IExpression, params?: IBoundParams): string;
}

/**
 * A class of expressions, the key of the builders registry.
 */
export type IExpressionConstructor = abstract new (...args: never[]) => IExpression;

/**
 * A class of builders, created with the query builder that asks for it.
 */
export type IExpressionBuilderConstructor = new (queryBuilder: QueryBuilder) => IExpressionBuilder;

/**
 * A `:name` found in a SQL, and where.
 */
export interface IPlaceholder {
    placeholder: string;
    position: number;
}

/**
 * The mark of a query. `Yiisoft\Db\Query\QueryInterface` is tested with `instanceof` in the PHP (`IN (<sub-query>)`,
 * `EXISTS`); a query carries this key here, with the one of an expression. A registered symbol, as `EXPRESSION`.
 */
export const QUERY: unique symbol = Symbol.for('@blackcube/query.query');

/**
 * A query, built into the SQL as a sub-query where a condition takes one.
 */
export interface IQuery extends IExpression {
    readonly [QUERY]: true;
}

/**
 * A join of a query: its type as it is written in the SQL (`INNER JOIN`), its table — a name, `{ alias: table }` or
 * a sub-query under its alias — and its condition, empty when it has none.
 */
export type IJoin = [type: string, table: unknown, on: ICondition | null];

/**
 * A query added to another by `UNION`, or `UNION ALL`.
 */
export interface IUnion {
    query: IQuery | string;
    all: boolean;
}

/**
 * A row read from the server: its values by column name.
 */
export type IRow = Record<string, unknown>;

/**
 * What the rows of a query are indexed by: the name of a column, or what gives the key of a row.
 */
export type IIndexBy = string | ((row: IRow) => string | number);

/**
 * What turns the rows of a query into what the query gives — the models of a query of models. It takes the rows it
 * is given together and gives as many results, in the same order; it may give them in a promise, when it reads the
 * database itself.
 */
export type IResultCallback = (rows: IRow[]) => unknown[] | Promise<unknown[]>;

/**
 * What the server returns for a statement.
 */
export interface IStatementResult {
    /** The rows of a `SELECT`, by column name; empty for a statement that writes. */
    rows: Array<Record<string, unknown>>;
    /** The names of the columns of the rows, in their order. */
    columns: string[];
    /** The rows a statement has changed, inserted or deleted; the number of rows of a `SELECT`. */
    affectedRows: number;
}

/**
 * The options of a `LIKE`, after its column and its value: `['like', 'path', 'blog/%', { escape: false }]` — the
 * named keys of the condition in the PHP (`['like', 'path', 'blog/%', 'escape' => false]`).
 */
export interface ILikeOptions {
    /** `true` compares as `BINARY`; the collation of the column decides when absent. */
    caseSensitive?: boolean;
    /** `false` leaves `%`, `_` and `\` of the value as they are; they are escaped when absent. */
    escape?: boolean;
    /** Where the wildcards go, on both sides when absent. */
    mode?: LikeMode;
    /** How several values are joined, `AND` when absent. */
    conjunction?: LikeConjunction;
}

/**
 * A class of conditions the operator format creates: `['like', 'title', 'x']` asks the class registered for `LIKE`
 * (`ConditionInterface::fromArrayDefinition()`).
 */
export interface IConditionConstructor {
    /**
     * @param operator in upper case
     * @param operands what follows the operator in the condition
     * @throws InvalidArgumentError when the operands do not suit the condition
     */
    fromArrayDefinition(operator: string, operands: unknown[]): IExpression;
}

/**
 * An index of a table (`Yiisoft\Db\Constraint\Index`).
 */
export interface IIndex {
    readonly name: string;
    /** The columns of the index, in their order. */
    readonly columnNames: string[];
    readonly isUnique: boolean;
    /** Whether the index is the primary key of the table. */
    readonly isPrimaryKey: boolean;
}

/**
 * What is known of a column when it is created: what the server tells of it, and what its definition (`int(10)
 * unsigned`) holds.
 */
export interface IColumnInfo {
    autoIncrement?: boolean;
    characterSet?: string | null;
    check?: string | null;
    collation?: string | null;
    comment?: string | null;
    /** Whether the server computes the column from others. */
    computed?: boolean;
    /** The time zone the server gives the dates of the column in: `UTC`, or an offset as `+02:00`. */
    dbTimezone?: string;
    /** The type of the column as the server calls it: `int`, `varchar`, `datetime`. */
    dbType?: string | null;
    /** The default value as the server writes it, before it is converted. Absent, the column is given none. */
    defaultValueRaw?: string | null;
    extra?: string | null;
    name?: string | null;
    notNull?: boolean | null;
    primaryKey?: boolean;
    /** The number of digits after the decimal point. */
    scale?: number | null;
    size?: number | null;
    unique?: boolean;
    unsigned?: boolean;
    /** The values of an `ENUM`. */
    values?: string[];
}
