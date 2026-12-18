/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import {
    isPhpIterable,
    isPhpTruthy,
    isPlainObject,
    PHP_ASCII_SPACE,
    phpInteger,
    phpNumber,
    phpTrim,
} from '@blackcube/nodejs-php-compat';
import { isBound, mergeParams, replaceParams } from './bound-params';
import { Between, NotBetween } from './conditions/between';
import { BetweenBuilder } from './conditions/builders/between-builder';
import { CompareBuilder } from './conditions/builders/compare-builder';
import { ExistsBuilder } from './conditions/builders/exists-builder';
import { InBuilder } from './conditions/builders/in-builder';
import { JsonOverlapsBuilder } from './conditions/builders/json-overlaps-builder';
import { LikeBuilder } from './conditions/builders/like-builder';
import { LogicalBuilder } from './conditions/builders/logical-builder';
import { NotBuilder } from './conditions/builders/not-builder';
import { SimpleBuilder } from './conditions/builders/simple-builder';
import {
    Equals,
    GreaterThan,
    GreaterThanOrEqual,
    LessThan,
    LessThanOrEqual,
    NotEquals,
} from './conditions/compare';
import { Exists, NotExists } from './conditions/exists';
import { In, NotIn } from './conditions/in';
import { Like, NotLike } from './conditions/like';
import { AndX, OrX } from './conditions/logical';
import { Not } from './conditions/not';
import { ArrayOverlaps, JsonOverlaps } from './conditions/overlaps';
import { Simple } from './conditions/simple';
import { DMLQueryBuilder } from './dml-query-builder';
import type { IBatchRow, IColumnValues } from './dml-query-builder';
import { ArrayValue, ColumnName, Expression, JsonValue, Param } from './expression';
import {
    ArrayValueBuilder,
    ColumnNameBuilder,
    ExpressionBuilder,
    JsonValueBuilder,
    ParamBuilder,
} from './expression-builder';
import { isExpression } from './is-expression';
import { isQuery } from './is-query';
import { keyedList } from './keyed-list';
import type { IKeyedList } from './keyed-list';
import { Query } from './query';
import type { IFrom, IOrderBy, ISelect } from './query';
import { QueryExpressionBuilder } from './query-expression-builder';
import { DataType, SortDirection } from './query.enums';
import { InvalidArgumentError, NotSupportedError } from './query.errors';
import type {
    IBoundParams,
    ICondition,
    IConditionConstructor,
    IExpression,
    IExpressionBuilder,
    IExpressionBuilderConstructor,
    IExpressionConstructor,
    IJoin,
    IUnion,
} from './query.interfaces';
import type { Quoter } from './quoter';
import type { Schema } from './schema';
import { SqlParser } from './sql-parser';

const TRUE_VALUE = 'TRUE';

const FALSE_VALUE = 'FALSE';

const NULL_VALUE = 'NULL';

/**
 * What separates the clauses of a SQL.
 */
const SEPARATOR = ' ';

/**
 * The limit MySQL is given when a query has an offset and no limit: 2^64 - 1.
 */
const NO_LIMIT = '18446744073709551615';

/**
 * A column followed by its alias in a `SELECT`: `id AS i`, `u.name n` — the pattern of `buildSelect()`.
 */
const COLUMN_ALIAS = new RegExp(`^([^\\n]*?)(?:${PHP_ASCII_SPACE}+[aA][sS]${PHP_ASCII_SPACE}+|${PHP_ASCII_SPACE}+)([A-Za-z0-9_\\-.]+)\\n?$`);

/**
 * A table followed by its alias in a `FROM`: `user u`, `user AS u` — the pattern of `extractAlias()`.
 */
const TABLE_ALIAS = new RegExp(`^([^\\n]*?)(?:${PHP_ASCII_SPACE}+[aA][sS]|)${PHP_ASCII_SPACE}+([^ ]+)$`);

/**
 * Builds the SQL of MySQL and MariaDB — the port of `Yiisoft\Db\QueryBuilder\AbstractQueryBuilder`, of
 * `AbstractDQLQueryBuilder` and of their MySQL classes.
 *
 * A value goes into a SQL the way the PHP puts it: a string is bound under `:qp0`, `:qp1`…; an integer, a float, a
 * boolean and `null` are written in the SQL; an expression is built by the builder registered for its class. A
 * condition is given in the format of Yii — a hash, an operator, a SQL string, an expression — and becomes an
 * expression of the class registered for its operator. A query is written clause by clause: `SELECT`, `FROM`, the
 * joins, `WHERE`, `GROUP BY`, `HAVING`, then `ORDER BY` and `LIMIT`, then the unions.
 */
export class QueryBuilder {
    /**
     * The prefix of the placeholders the builder names itself.
     */
    static readonly PARAM_PREFIX = ':qp';

    private readonly quoter: Quoter;

    private readonly dmlBuilder: DMLQueryBuilder;

    private conditionClasses: Map<string, IConditionConstructor>;

    private expressionBuilders: Map<IExpressionConstructor, IExpressionBuilderConstructor>;

    /**
     * @param schema the schema the SQL that writes reads its columns from; without one no written value is converted
     */
    constructor(quoter: Quoter, schema: Schema | null = null) {
        this.quoter = quoter;
        this.dmlBuilder = new DMLQueryBuilder(this, quoter, schema);
        this.conditionClasses = this.defaultConditionClasses();
        this.expressionBuilders = this.defaultExpressionBuilders();
    }

    /**
     * Bind a value under the next free name: `:qp<number of parameters bound>`, then `:qp<n>_0`, `:qp<n>_1`… when the
     * name is taken.
     *
     * @returns the name
     */
    bindParam(value: unknown, params: IBoundParams = {}): string {
        const count = Object.keys(params).length;
        let name = `${QueryBuilder.PARAM_PREFIX}${count}`;
        let additionalCount = 0;

        while (isBound(params, name) === true) {
            name = `${QueryBuilder.PARAM_PREFIX}${count}_${additionalCount}`;
            additionalCount += 1;
        }

        params[name] = value;

        return name;
    }

    /**
     * The SQL of a query and the parameters it binds. The parameters given come first, the ones of the query after:
     * a name the query has takes its value.
     *
     * @param params the parameters bound so far; they are left as they are
     * @returns the SQL, and all the parameters
     */
    build(query: Query, params: IBoundParams = {}): [string, IBoundParams] {
        const prepared = query.prepare(this);
        const bound: IBoundParams = { ...params };

        mergeParams(bound, prepared.getParams());

        const clauses = [
            this.buildSelect(prepared.getSelect(), bound, prepared.getDistinct(), prepared.getSelectOption()),
            this.buildFrom(prepared.getFrom(), bound),
            this.buildJoin(prepared.getJoins(), bound),
            this.buildWhere(prepared.getWhere(), bound),
            this.buildGroupBy(prepared.getGroupBy(), bound),
            this.buildHaving(prepared.getHaving(), bound),
        ];
        let sql = clauses.filter((clause) => clause !== '').join(SEPARATOR);

        sql = this.buildOrderByAndLimit(sql, prepared.getOrderBy(), prepared.getLimit(), prepared.getOffset(), bound);

        const union = this.buildUnion(prepared.getUnions(), bound);

        if (union !== '') {
            sql = `(${sql})${SEPARATOR}${union}`;
        }

        return [sql, bound];
    }

    /**
     * The SQL of a condition, its parameters added to the bound ones. Nothing — `null`, an empty string, an empty
     * list or object — gives an empty SQL. A SQL string takes the parameters bound so far as its own: one of them
     * that is an expression is built in the place of its placeholder.
     *
     *     buildCondition({ active: true, title: 'x' }, params)     // (`active` = TRUE) AND (`title` = :qp0)
     *     buildCondition(['or', ['>', 'level', 2], { id: [1, 2] }], params)
     */
    buildCondition(condition: ICondition | null | undefined, params: IBoundParams = {}): string {
        let sql: string;

        if (this.isEmptyCondition(condition) === true) {
            sql = condition === '0' ? '0' : '';
        } else {
            let expression: IExpression;

            if (Array.isArray(condition) === true || isPlainObject(condition) === true) {
                expression = this.createConditionFromArray(condition as unknown[] | Record<string, unknown>);
            } else if (typeof condition === 'string') {
                const names = Object.keys(params);
                const isList = names.every((name, index) => name === String(index));

                expression = new Expression(condition, isList === true ? names.map((name) => params[name]) : { ...params });
                for (const name of names) {
                    delete params[name];
                }
            } else {
                expression = condition as IExpression;
            }

            sql = this.buildExpression(expression, params);
        }

        return sql;
    }

    /**
     * The SQL of an expression, its parameters added to the bound ones.
     */
    buildExpression(expression: IExpression, params: IBoundParams = {}): string {
        return this.getExpressionBuilder(expression).build(expression, params);
    }

    /**
     * The `FROM` of a query, empty without a table.
     */
    buildFrom(tables: IFrom, params: IBoundParams): string {
        return tables.size === 0 ? '' : `FROM ${this.quoteTableNames(tables, params).join(', ')}`;
    }

    /**
     * The `GROUP BY` of a query, empty without a column. A column that holds a parenthesis is written as it is.
     */
    buildGroupBy(columns: Array<string | IExpression>, params: IBoundParams = {}): string {
        const written = columns.map((column) => {
            let sql: string;

            if (isExpression(column) === true) {
                sql = this.buildExpression(column as IExpression, params);
            } else if ((column as string).includes('(') === false) {
                sql = this.quoter.quoteColumnName(column as string);
            } else {
                sql = column as string;
            }

            return sql;
        });

        return written.length === 0 ? '' : `GROUP BY ${written.join(', ')}`;
    }

    /**
     * The `HAVING` of a query, empty without a condition.
     */
    buildHaving(condition: ICondition | null, params: IBoundParams = {}): string {
        const having = this.buildCondition(condition, params);

        return having === '' ? '' : `HAVING ${having}`;
    }

    /**
     * The joins of a query. The condition of a join in hash format compares columns: a string value is the name of
     * a column, quoted, where the `WHERE` of a query would bind it.
     *
     * @throws InvalidArgumentError when a join has no type or no table
     */
    buildJoin(joins: IJoin[], params: IBoundParams): string {
        const written = joins.map((join) => {
            const [type, table, on] = join;

            if (type === null || type === undefined || table === null || table === undefined) {
                throw new InvalidArgumentError('A join clause must be specified as an array of join type, join table, and optionally join condition.');
            }

            const tables = this.quoteTableNames(keyedList(table) as IFrom, params);
            let sql = `${type} ${tables[0] ?? ''}`;

            if (on !== null && on !== undefined) {
                let condition = on;

                if (isPlainObject(on) === true) {
                    condition = Object.fromEntries(Object.entries(on).map(([column, value]) => [
                        column,
                        typeof value === 'string' ? new ColumnName(value) : value,
                    ]));
                }

                const built = this.buildCondition(condition, params);

                if (built !== '') {
                    sql = `${sql} ON ${built}`;
                }
            }

            return sql;
        });

        return written.join(SEPARATOR);
    }

    /**
     * The `LIMIT` of a query, as MySQL writes it: `LIMIT n OFFSET m`; an offset without a limit gives
     * `LIMIT m, 18446744073709551615`. A limit counts when it is a whole number, zero or more; an offset when it is
     * one or more.
     */
    buildLimit(limit: IExpression | number | null, offset: IExpression | number | null): string {
        let sql = '';

        if (this.hasLimit(limit) === true) {
            sql = `LIMIT ${this.writtenLimit(limit)}`;

            if (this.hasOffset(offset) === true) {
                sql = `${sql} OFFSET ${this.writtenLimit(offset)}`;
            }
        } else if (this.hasOffset(offset) === true) {
            sql = `LIMIT ${this.writtenLimit(offset)}, ${NO_LIMIT}`;
        }

        return sql;
    }

    /**
     * The `ORDER BY` of a query, empty without a sort. `DESC` is written, `ASC` is not.
     *
     * @throws TypeError when a sort that is not an expression has no column name
     */
    buildOrderBy(columns: IOrderBy, params: IBoundParams = {}): string {
        const orders: string[] = [];

        for (const [name, direction] of columns) {
            if (isExpression(direction) === true) {
                orders.push(this.buildExpression(direction as IExpression, params));
            } else {
                if (typeof name !== 'string') {
                    throw new TypeError('QueryBuilder.buildOrderBy(): a sort is a direction under a column name, or an expression');
                }
                orders.push(`${this.quoter.quoteColumnName(name)}${direction === SortDirection.DESC ? ' DESC' : ''}`);
            }
        }

        return orders.length === 0 ? '' : `ORDER BY ${orders.join(', ')}`;
    }

    /**
     * A SQL followed by its `ORDER BY` and its `LIMIT`.
     */
    buildOrderByAndLimit(
        sql: string,
        orderBy: IOrderBy,
        limit: IExpression | number | null,
        offset: IExpression | number | null,
        params: IBoundParams = {},
    ): string {
        const parts = [sql, this.buildOrderBy(orderBy, params), this.buildLimit(limit, offset)];

        return parts.filter((part, index) => index === 0 || part !== '').join(SEPARATOR);
    }

    /**
     * The `SELECT` of a query, `SELECT *` without a column. A column is quoted, with its alias when it has one; a
     * column that holds a parenthesis is written as it is; anything that is not a string — an expression, a
     * sub-query, a number — is written as a value.
     *
     * @param selectOption what follows `SELECT`: `SQL_CALC_FOUND_ROWS`
     */
    buildSelect(columns: ISelect, params: IBoundParams, distinct = false, selectOption: string | null = null): string {
        let select = distinct === true ? 'SELECT DISTINCT' : 'SELECT';
        const written: string[] = [];

        if (selectOption !== null) {
            select = `${select} ${selectOption}`;
        }

        for (const [alias, column] of columns) {
            const isAliased = typeof alias === 'string';
            const matches = isAliased === false && typeof column === 'string' && column.includes('(') === false ? COLUMN_ALIAS.exec(column) : null;
            let sql: string;

            if (matches !== null) {
                sql = `${this.quoter.quoteColumnName(matches[1])} AS ${this.quoter.quoteSimpleColumnName(matches[2])}`;
            } else {
                if (typeof column !== 'string') {
                    sql = this.buildValue(column, params);
                } else if (column.includes('(') === false) {
                    sql = this.quoter.quoteColumnName(column);
                } else {
                    sql = column;
                }

                if (isAliased === true && alias !== column) {
                    sql = `${sql} AS ${this.quoter.quoteColumnName(alias as string)}`;
                }
            }

            written.push(sql);
        }

        return written.length === 0 ? `${select} *` : `${select} ${written.join(', ')}`;
    }

    /**
     * The unions of a query: `UNION ( <sql> )`, `UNION ALL ( <sql> )`.
     */
    buildUnion(unions: IUnion[], params: IBoundParams): string {
        let result = '';

        for (const union of unions) {
            let sql = union.query;

            if (union.query instanceof Query) {
                const [built, builtParams] = this.build(union.query, params);

                replaceParams(params, builtParams);
                sql = built;
            }

            result = `${result}UNION ${union.all === true ? 'ALL ' : ''}( ${String(sql)} ) `;
        }

        return phpTrim(result);
    }

    /**
     * What stands for a value in a SQL: the value itself for a number, a boolean and `null`; a placeholder for a
     * string, bound as a `Param`; the SQL of an expression. A list becomes a JSON array, a plain object a JSON
     * object, bytes a large object.
     */
    buildValue(value: unknown, params: IBoundParams): string {
        let sql: string;

        if (value === null || value === undefined) {
            sql = NULL_VALUE;
        } else if (typeof value === 'boolean') {
            sql = value === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (typeof value === 'number') {
            sql = phpNumber(value);
        } else if (typeof value === 'bigint') {
            sql = value.toString();
        } else if (typeof value === 'string') {
            sql = this.bindParam(new Param(value, DataType.STRING), params);
        } else if (Array.isArray(value) === true) {
            sql = this.buildExpression(new ArrayValue(value as unknown[]), params);
        } else if (value instanceof Param) {
            sql = this.bindParam(value, params);
        } else if (isExpression(value) === true) {
            sql = this.buildExpression(value as IExpression, params);
        } else if (value instanceof Uint8Array) {
            sql = this.bindParam(new Param(value, DataType.LOB), params);
        } else if (this.isPlainObject(value) === true) {
            sql = this.buildExpression(new JsonValue(value), params);
        } else {
            sql = this.bindParam(value, params);
        }

        return sql;
    }

    /**
     * The `WHERE` of a query, empty without a condition.
     */
    buildWhere(condition: ICondition | null, params: IBoundParams = {}): string {
        const where = this.buildCondition(condition, params);

        return where === '' ? '' : `WHERE ${where}`;
    }

    /**
     * The SQL that deletes the rows of a table a condition gives, all of them without a condition.
     */
    delete(table: string, condition: ICondition | null, params: IBoundParams): string {
        return this.dmlBuilder.delete(table, condition, params);
    }

    /**
     * The SQL that inserts a row, or the rows a query gives. Each value is converted by the column it goes to: the
     * schema of the table is read, hence the promise.
     *
     * @param columns the values by column name, or a query that names what it selects
     * @param params the parameters bound so far, the ones of the values are added to them
     */
    async insert(table: string, columns: IColumnValues | Query, params: IBoundParams = {}): Promise<string> {
        return await this.dmlBuilder.insert(table, columns, params);
    }

    /**
     * The SQL that inserts several rows at once, empty without a row.
     *
     * @param rows the rows: lists of values in the order of the columns, or values by column name
     * @param columns the column names; the names of the first row when absent
     */
    async insertBatch(table: string, rows: Iterable<IBatchRow>, columns: string[] = [], params: IBoundParams = {}): Promise<string> {
        return await this.dmlBuilder.insertBatch(table, rows, columns, params);
    }

    /**
     * The SQL that updates the rows of a table a condition gives, all of them without a condition.
     *
     * @param columns the new values by column name
     * @param from other tables the update reads
     */
    async update(
        table: string,
        columns: IColumnValues,
        condition: ICondition | null,
        from: unknown = null,
        params: IBoundParams = {},
    ): Promise<string> {
        return await this.dmlBuilder.update(table, columns, condition, from, params);
    }

    /**
     * The SQL that inserts a row, or updates the one that holds the same unique values.
     *
     * @param updateColumns `true` updates every inserted column that is not unique, `false` leaves the existing row,
     * values by column name are the ones to update with
     */
    async upsert(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        params: IBoundParams = {},
    ): Promise<string> {
        return await this.dmlBuilder.upsert(table, insertColumns, updateColumns, params);
    }

    /**
     * The SQL of an upsert followed by the one that reads the row it has written, joined by `;`.
     *
     * @param returnColumns the columns to read, all the columns of the table when absent
     */
    async upsertReturning(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        returnColumns: string[] | null = null,
        params: IBoundParams = {},
    ): Promise<string> {
        return await this.dmlBuilder.upsertReturning(table, insertColumns, updateColumns, returnColumns, params);
    }

    /**
     * The two statements of `upsertReturning()`, `null` in the place of the second one when there is no column to
     * read. A command runs them one after the other.
     */
    async upsertReturningStatements(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        returnColumns: string[] | null = null,
        params: IBoundParams = {},
    ): Promise<[upsert: string, select: string | null]> {
        return await this.dmlBuilder.upsertReturningStatements(table, insertColumns, updateColumns, returnColumns, params);
    }

    /**
     * The expression of a condition in hash or operator format.
     *
     * In operator format the operator, put in upper case, gives the class registered for it, `Simple` when none is.
     * In hash format every column makes an `Equals`, an `In` when its value is a list, a plain object or a query;
     * several columns are joined by an `AndX`.
     *
     * @throws InvalidArgumentError when a list does not start with an operator, or when the operands do not suit it
     */
    createConditionFromArray(condition: unknown[] | Record<string, unknown>): IExpression {
        let created: IExpression;

        if (Array.isArray(condition) === true && condition[0] !== null && condition[0] !== undefined) {
            const [first, ...operands] = condition as unknown[];
            const operator = String(first).replace(/[a-z]+/g, (letters) => letters.toUpperCase());
            const conditionClass = this.conditionClasses.get(operator) ?? Simple;

            created = conditionClass.fromArrayDefinition(operator, operands);
        } else {
            if (Array.isArray(condition) === true && (condition as unknown[]).length > 0) {
                throw new InvalidArgumentError('Condition array must have string keys.');
            }

            const conditions = Object.entries(condition).map(([column, value]) => (isPhpIterable(value) === true || isQuery(value) === true
                ? new In(column, value)
                : new Equals(column, value)));

            created = conditions.length === 1 ? conditions[0] : new AndX(...conditions);
        }

        return created;
    }

    /**
     * The builder registered for the class of an expression.
     */
    getExpressionBuilder(expression: IExpression): IExpressionBuilder {
        const expressionClass = expression.constructor as IExpressionConstructor;
        const builderClass = this.expressionBuilders.get(expressionClass);

        if (builderClass === undefined) {
            throw new NotSupportedError(`Expression of class ${expressionClass.name} can not be built in ${this.constructor.name}`);
        }

        return new builderClass(this);
    }

    getQuoter(): Quoter {
        return this.quoter;
    }

    /**
     * A bound parameter written as a SQL literal, by its type.
     */
    prepareParam(param: Param): string {
        let sql: string;

        if (param.type === DataType.BOOLEAN) {
            sql = isPhpTruthy(param.value) === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (param.type === DataType.INTEGER) {
            sql = phpInteger(param.value);
        } else if (param.type === DataType.LOB) {
            sql = this.prepareBinary(param.value);
        } else if (param.type === DataType.NULL) {
            sql = NULL_VALUE;
        } else {
            sql = this.prepareValue(param.value);
        }

        return sql;
    }

    /**
     * A value written as a SQL literal, nothing bound: what a raw SQL carries in the place of its placeholders.
     */
    prepareValue(value: unknown): string {
        let sql: string;

        if (value === null || value === undefined) {
            sql = NULL_VALUE;
        } else if (typeof value === 'boolean') {
            sql = value === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (typeof value === 'number') {
            sql = phpNumber(value);
        } else if (typeof value === 'bigint') {
            sql = value.toString();
        } else if (typeof value === 'string') {
            sql = this.quoter.quoteValue(value);
        } else if (Array.isArray(value) === true) {
            sql = this.prepareExpression(new ArrayValue(value as unknown[]));
        } else if (value instanceof Param) {
            sql = this.prepareParam(value);
        } else if (isExpression(value) === true) {
            sql = this.prepareExpression(value as IExpression);
        } else if (value instanceof Uint8Array) {
            sql = this.prepareBinary(value);
        } else if (this.isPlainObject(value) === true) {
            sql = this.prepareExpression(new JsonValue(value));
        } else {
            sql = this.quoter.quoteValue(String(value));
        }

        return sql;
    }

    /**
     * A SQL with placeholders replaced: each one once, at its first occurrence out of the quoted strings and the
     * comments. A list of replacements replaces nothing.
     *
     * @param replacements by placeholder, with or without its colon
     */
    replacePlaceholders(sql: string, replacements: Record<string, string> | string[]): string {
        let replaced = sql;
        const named = replacements as Record<string, string>;

        if (isBound(named, '0') === false) {
            const pending = new Map<string, string>();
            const names = Object.keys(named);

            for (const name of names.filter((placeholder) => placeholder.charAt(0) === ':')) {
                pending.set(name, named[name]);
            }
            for (const name of names.filter((placeholder) => placeholder.charAt(0) !== ':')) {
                pending.set(`:${name}`, named[name]);
            }

            const parser = this.createSqlParser(sql);
            let offset = 0;
            let found = parser.getNextPlaceholder();

            while (found !== null) {
                const replacement = pending.get(found.placeholder);

                if (replacement !== undefined) {
                    const start = found.position + offset;

                    replaced = `${replaced.slice(0, start)}${replacement}${replaced.slice(start + found.placeholder.length)}`;
                    offset += replacement.length - found.placeholder.length;
                    pending.delete(found.placeholder);
                }

                found = pending.size === 0 ? null : parser.getNextPlaceholder();
            }
        }

        return replaced;
    }

    /**
     * The SQL that tells whether another one gives a row: `SELECT EXISTS(<sql>) AS \`0\``.
     */
    selectExists(rawSql: string): string {
        return `SELECT EXISTS(${rawSql}) AS ${this.quoter.quoteSimpleColumnName('0')}`;
    }

    /**
     * Register classes of conditions for operators, over the ones already known: an operator of the application, or
     * another class for a known one.
     *
     * @param classes by operator, in upper case
     */
    setConditionClasses(classes: Map<string, IConditionConstructor>): void {
        for (const [operator, conditionClass] of classes) {
            this.conditionClasses.set(operator, conditionClass);
        }
    }

    /**
     * Register builders for classes of expressions, over the ones already known: a class of queries to embed as a
     * sub-query, a class of the application.
     */
    setExpressionBuilders(builders: Map<IExpressionConstructor, IExpressionBuilderConstructor>): void {
        for (const [expressionClass, builderClass] of builders) {
            this.expressionBuilders.set(expressionClass, builderClass);
        }
    }

    protected createSqlParser(sql: string): SqlParser {
        return new SqlParser(sql);
    }

    /**
     * The class of conditions of every operator of the operator format.
     */
    protected defaultConditionClasses(): Map<string, IConditionConstructor> {
        return new Map<string, IConditionConstructor>([
            ['NOT', Not],
            ['AND', AndX],
            ['OR', OrX],
            ['=', Equals],
            ['!=', NotEquals],
            ['<>', NotEquals],
            ['>', GreaterThan],
            ['>=', GreaterThanOrEqual],
            ['<', LessThan],
            ['<=', LessThanOrEqual],
            ['BETWEEN', Between],
            ['NOT BETWEEN', NotBetween],
            ['IN', In],
            ['NOT IN', NotIn],
            ['LIKE', Like],
            ['NOT LIKE', NotLike],
            ['EXISTS', Exists],
            ['NOT EXISTS', NotExists],
            ['ARRAY OVERLAPS', ArrayOverlaps],
            ['JSON OVERLAPS', JsonOverlaps],
        ]);
    }

    protected defaultExpressionBuilders(): Map<IExpressionConstructor, IExpressionBuilderConstructor> {
        return new Map<IExpressionConstructor, IExpressionBuilderConstructor>([
            [Query, QueryExpressionBuilder],
            [Param, ParamBuilder],
            [Expression, ExpressionBuilder],
            [ArrayValue, ArrayValueBuilder],
            [JsonValue, JsonValueBuilder],
            [ColumnName, ColumnNameBuilder],
            [Not, NotBuilder],
            [AndX, LogicalBuilder],
            [OrX, LogicalBuilder],
            [Between, BetweenBuilder],
            [NotBetween, BetweenBuilder],
            [In, InBuilder],
            [NotIn, InBuilder],
            [Like, LikeBuilder],
            [NotLike, LikeBuilder],
            [Equals, CompareBuilder],
            [NotEquals, CompareBuilder],
            [GreaterThan, CompareBuilder],
            [GreaterThanOrEqual, CompareBuilder],
            [LessThan, CompareBuilder],
            [LessThanOrEqual, CompareBuilder],
            [Exists, ExistsBuilder],
            [NotExists, ExistsBuilder],
            [Simple, SimpleBuilder],
            [JsonOverlaps, JsonOverlapsBuilder],
        ]);
    }

    /**
     * The name and the alias of a table written `user u` or `user AS u`.
     *
     * @returns `null` when the table has no alias
     */
    protected extractAlias(table: string): [name: string, alias: string] | null {
        const matches = TABLE_ALIAS.exec(table);

        return matches === null ? null : [matches[1], matches[2]];
    }

    /**
     * Whether a limit counts: a whole number, zero or more, or an expression that writes one.
     */
    protected hasLimit(limit: unknown): boolean {
        return /^[0-9]+$/.test(this.digits(limit));
    }

    /**
     * Whether an offset counts: a whole number, one or more, or an expression that writes one.
     */
    protected hasOffset(offset: unknown): boolean {
        const digits = this.digits(offset);

        return /^[0-9]+$/.test(digits) === true && digits !== '0';
    }

    /**
     * Whether a condition is nothing: `null`, an empty string, `'0'`, an empty list or an empty plain object — the
     * `empty()` of the PHP.
     */
    protected isEmptyCondition(condition: unknown): boolean {
        return condition === null
            || condition === undefined
            || condition === ''
            || condition === '0'
            || (Array.isArray(condition) === true && (condition as unknown[]).length === 0)
            || (isPlainObject(condition) === true && Object.keys(condition as Record<string, unknown>).length === 0);
    }

    /**
     * Whether a value is an object written with braces: the associative array of the PHP.
     */
    protected isPlainObject(value: unknown): boolean {
        return isPlainObject(value);
    }

    /**
     * Bytes written as a hexadecimal literal.
     */
    protected prepareBinary(value: unknown): string {
        let binary: Uint8Array;

        if (value instanceof Uint8Array) {
            binary = value;
        } else if (typeof value === 'number') {
            binary = Buffer.from(phpNumber(value));
        } else {
            binary = Buffer.from(String(value));
        }

        return `0x${Buffer.from(binary).toString('hex')}`;
    }

    /**
     * An expression written with its parameters as literals in the place of their placeholders.
     */
    protected prepareExpression(expression: IExpression): string {
        const params: IBoundParams = {};
        const sql = this.buildExpression(expression, params);
        const replacements: Record<string, string> = {};

        for (const [name, value] of Object.entries(params)) {
            replacements[name] = this.prepareValue(value);
        }

        return this.replacePlaceholders(sql, replacements);
    }

    /**
     * The tables of a `FROM` or of a join as they are written in the SQL: a name quoted, followed by its alias; a
     * sub-query between parentheses, followed by its alias; an expression as it builds; a string that holds a
     * parenthesis as it is.
     */
    protected quoteTableNames(tables: IKeyedList<unknown>, params: IBoundParams): string[] {
        const written: string[] = [];

        for (const [alias, table] of tables) {
            let sql: string;

            if (table instanceof Query) {
                const [built, builtParams] = this.build(table, params);

                replaceParams(params, builtParams);
                sql = `(${built}) ${this.quoter.quoteTableName(String(alias))}`;
            } else if (typeof table === 'string' && typeof alias === 'string') {
                sql = `${table.includes('(') === false ? this.quoter.quoteTableName(table) : table} ${this.quoter.quoteTableName(alias)}`;
            } else if (isExpression(table) === true) {
                const built = this.buildExpression(table as IExpression, params);

                sql = typeof alias === 'string' ? `${built} ${this.quoter.quoteTableName(alias)}` : built;
            } else if (typeof table === 'string' && table.includes('(') === false) {
                const aliased = this.extractAlias(table);

                sql = aliased === null
                    ? this.quoter.quoteTableName(table)
                    : `${this.quoter.quoteTableName(aliased[0])} ${this.quoter.quoteTableName(aliased[1])}`;
            } else {
                sql = String(table);
            }

            written.push(sql);
        }

        return written;
    }

    /**
     * A limit or an offset as a string: the digits of a number, what an expression writes, nothing for `null`.
     */
    protected digits(value: unknown): string {
        let digits = '';

        if (typeof value === 'number') {
            digits = phpNumber(value);
        } else if (value !== null && value !== undefined) {
            digits = String(value);
        }

        return digits;
    }

    /**
     * A limit or an offset as it is written in the SQL.
     */
    private writtenLimit(value: IExpression | number | null): string {
        return isExpression(value) === true ? this.buildExpression(value as IExpression) : this.digits(value);
    }
}
