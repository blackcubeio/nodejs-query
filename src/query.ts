/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpNumeric, isPhpTruthy, isPlainObject, PHP_ASCII_SPACE, phpTrim } from '@blackcube/nodejs-php-compat';
import { BatchQueryResult } from './batch-query-result';
import { appendList } from './bound-params';
import type { Command } from './command';
import type { Connection } from './connection';
import { DataReader } from './data-reader';
import { keyedList } from './keyed-list';
import type { IKeyedList } from './keyed-list';
import type { QueryBuilder } from './query-builder';
import { JoinType, SortDirection } from './query.enums';
import { LogicError } from './query.errors';
import { EXPRESSION, QUERY } from './query.interfaces';
import type {
    IBoundParams,
    ICondition,
    IExpression,
    IIndexBy,
    IJoin,
    IParams,
    IQuery,
    IResultCallback,
    IRow,
    IUnion,
} from './query.interfaces';

/**
 * What separates the items of a list written in a string: `'id, name'`.
 */
const LIST_SEPARATOR = new RegExp(`${PHP_ASCII_SPACE}*,${PHP_ASCII_SPACE}*`);

/**
 * A column followed by its alias: `id AS i`, `u.name n` — the pattern of `Query::normalizeSelect()`.
 */
const SELECT_ALIAS = new RegExp(`^([^\\n]*?)${PHP_ASCII_SPACE}+(?:[aA][sS]${PHP_ASCII_SPACE}+)?([A-Za-z0-9_\\-.]+)\\n?$`);

/**
 * A column followed by its direction: `left DESC` — the pattern of `Query::normalizeOrderBy()`.
 */
const SORT_DIRECTION = new RegExp(`^([^\\n]*?)${PHP_ASCII_SPACE}+(asc|desc)\\n?$`, 'i');

/**
 * What a query selects: a column, or a value written as it is, under its alias or under an index.
 */
export type ISelect = IKeyedList<unknown>;

/**
 * The tables of a query: a name or a sub-query, under its alias or under an index.
 */
export type IFrom = IKeyedList<string | IExpression>;

/**
 * The sorts of a query: a direction under a column name, or an expression under an index.
 */
export type IOrderBy = IKeyedList<SortDirection | IExpression>;

/**
 * The parts of a query, as its methods have set them.
 */
interface IQueryParts {
    select: ISelect;
    selectOption: string | null;
    distinct: boolean;
    from: IFrom;
    joins: IJoin[];
    where: ICondition | null;
    groupBy: Array<string | IExpression>;
    having: ICondition | null;
    orderBy: IOrderBy;
    limit: IExpression | number | null;
    offset: IExpression | number | null;
    unions: IUnion[];
    params: IBoundParams;
    indexBy: IIndexBy | null;
    resultCallback: IResultCallback | null;
}

/**
 * The parts of a `SELECT`, set one method after the other, and what reads its rows — the port of
 * `Yiisoft\Db\Query\Query`. The query builder writes its SQL; a query is also an expression, built as a sub-query
 * where a table, a column or a condition takes one.
 *
 *     const rows = await new Query(connection)
 *         .select(['id', { total: 'COUNT(*)' }])
 *         .from({ c: '{{%contents}}' })
 *         .andWhere({ active: true })
 *         .orderBy({ left: SortDirection.ASC })
 *         .limit(10)
 *         .all();
 *
 * Where the PHP keys an array by alias, a plain object is given: alone, or among the items of a list. Where the PHP
 * gives an array keyed by an index (`indexBy()`), a `Map` is given, in the order of the rows.
 */
export class Query implements IQuery {
    readonly [EXPRESSION] = true;

    readonly [QUERY] = true;

    private parts: IQueryParts = {
        select: new Map(),
        selectOption: null,
        distinct: false,
        from: new Map(),
        joins: [],
        where: null,
        groupBy: [],
        having: null,
        orderBy: new Map(),
        limit: null,
        offset: null,
        unions: [],
        params: {},
        indexBy: null,
        resultCallback: null,
    };

    private isExecutionEmulated = false;

    /**
     * @param db the connection the query reads from; without one the query only builds a SQL
     */
    constructor(protected readonly db: Connection | null = null) {
    }

    /**
     * Add sorts to the ones of the query. A column already sorted takes the new direction, in its place.
     */
    addOrderBy(columns: Record<string, SortDirection> | unknown[] | string | IExpression): this {
        const added = this.normalizeOrderBy(columns);

        if (this.parts.orderBy.size === 0) {
            this.parts.orderBy = added;
        } else {
            this.merge(this.parts.orderBy, added);
        }

        return this;
    }

    /**
     * Add parameters to the ones of the query: a name takes the new value, a list goes after the ones held under an
     * index.
     */
    addParams(params: IParams): this {
        const isList = Array.isArray(params);
        const count = isList === true ? (params as unknown[]).length : Object.keys(params).length;

        if (count > 0) {
            if (Object.keys(this.parts.params).length === 0) {
                this.parts.params = { ...params };
            } else if (isList === true) {
                appendList(this.parts.params, params as unknown[]);
            } else {
                Object.assign(this.parts.params, params);
            }
        }

        return this;
    }

    /**
     * Add columns to the selected ones. A column already selected, or an alias already taken, is replaced in its
     * place.
     */
    addSelect(columns: unknown): this {
        if (this.parts.select.size === 0) {
            this.select(columns);
        } else {
            this.merge(this.parts.select, this.normalizeSelect(columns));
        }

        return this;
    }

    /**
     * Run the query and give all its rows: a list, or the rows by key when the query has an index. The result
     * callback turns the rows into what the query gives.
     */
    async all<T = IRow>(): Promise<T[] | IKeyedList<T>> {
        let rows: T[] | IKeyedList<T> = [];

        if (this.isExecutionEmulated === false) {
            rows = await this.index<T>(await (await this.command()).queryAll());
        }

        return rows;
    }

    /**
     * Add a condition to the `HAVING` one, with `AND`.
     */
    andHaving(condition: ICondition, params: IParams = {}): this {
        this.parts.having = this.joined('and', this.parts.having, condition);

        return this.addParams(params);
    }

    /**
     * Add a condition to the `WHERE` one, with `AND`: alone on a query without a condition, `['and', …]` otherwise —
     * one more operand when the condition is already an `and`.
     */
    andWhere(condition: ICondition, params: IParams = {}): this {
        this.parts.where = this.joined('and', this.parts.where, condition);

        return this.addParams(params);
    }

    /**
     * The average of a column or of a SQL over the rows of the query, as the server gives it; `null` when it is no
     * number.
     */
    async average(sql: string): Promise<number | string | null> {
        return this.numeric(await this.queryScalar(`AVG(${sql})`));
    }

    /**
     * The rows of the query, read by batches.
     *
     *     for await (const rows of query.batch(100)) { … }
     */
    batch(batchSize = 100): BatchQueryResult {
        return new BatchQueryResult(this).batchSize(batchSize);
    }

    /**
     * Run the query and give the first column of its rows: a list, or the values by key when the query has an
     * index. An index given by a column name adds the column to the selected ones when the query selects one column.
     */
    async column(): Promise<unknown[] | IKeyedList<unknown>> {
        const indexBy = this.parts.indexBy;
        let column: unknown[] | IKeyedList<unknown> = [];

        if (this.isExecutionEmulated === false && indexBy === null) {
            column = await (await this.command()).queryColumn();
        } else if (this.isExecutionEmulated === false && indexBy !== null) {
            if (typeof indexBy === 'string' && this.parts.select.size === 1) {
                const [firstAlias] = this.getTablesUsedInFrom().keys();
                const isQualified = indexBy.includes('.') === true || firstAlias === undefined;

                this.merge(this.parts.select, new Map([[0, isQualified === true ? indexBy : `${firstAlias}.${indexBy}`]]));
            }

            const rows = await (await this.command()).queryAll();

            if (rows.length > 0) {
                const [valueName] = Object.keys(rows[0]);
                const keyName = typeof indexBy === 'string' ? indexBy.slice(indexBy.indexOf('.') + 1) : '';

                column = new Map(rows.map((row) => [typeof indexBy === 'string' ? row[keyName] as string | number : indexBy(row), row[valueName]]));
            }
        }

        return column;
    }

    /**
     * The number of rows of the query: a number, its digits in a string beyond 2^53.
     *
     * @param sql what is counted, every row when absent
     */
    async count(sql = '*'): Promise<number | string> {
        const count = await this.queryScalar(`COUNT(${sql})`);
        let counted: number | string = 0;

        if (typeof count === 'number') {
            counted = count;
        } else if (typeof count === 'string' || typeof count === 'bigint') {
            counted = Number.isSafeInteger(Number(count)) === true ? Number(count) : String(count);
        }

        return counted;
    }

    /**
     * The command that runs the query: its SQL, built now, with its parameters.
     *
     * @throws LogicError when the query has no connection
     */
    createCommand(): Command {
        const db = this.connection();
        const [sql, params] = db.getQueryBuilder().build(this);

        return db.createCommand(sql, params);
    }

    distinct(value = true): this {
        this.parts.distinct = value;

        return this;
    }

    /**
     * The rows of the query, read one after the other, each one through the result callback.
     *
     *     for await (const row of query.each()) { … }
     */
    each<T = IRow>(): DataReader<T> {
        const resultCallback = this.parts.resultCallback;
        const reader = new DataReader(async () => await (await this.command()).queryAll());

        return reader
            .indexBy(this.parts.indexBy)
            .resultCallback<T>(resultCallback === null ? null : async (row: IRow) => (await resultCallback([row]))[0] as T);
    }

    /**
     * What the query awaits before it is built and run: nothing here. A query of models reads the schema of its table
     * and the models its relation goes through.
     */
    async beforeExecution(): Promise<void> {
    }

    /**
     * Make the query read nothing when it is run: it gives no row, without a call to the database.
     */
    emulateExecution(value = true): this {
        this.isExecutionEmulated = value;

        return this;
    }

    /**
     * Whether the query gives a row.
     */
    async exists(): Promise<boolean> {
        let exists = false;

        if (this.isExecutionEmulated === false) {
            const command = await this.command();
            const params = command.getParams();

            command.setSql(this.connection().getQueryBuilder().selectExists(command.getSql())).bindValues(params);
            exists = isPhpTruthy(await command.queryScalar());
        }

        return exists;
    }

    /**
     * The tables of the query: `'user'`, `'user u'`, `'user, post p'`, `{ u: 'user' }`, `{ s: subQuery }`, an
     * expression.
     */
    from(tables: Record<string, unknown> | unknown[] | string | IExpression): this {
        this.parts.from = this.normalizeExpressions(tables) as IFrom;

        return this;
    }

    getDistinct(): boolean {
        return this.parts.distinct;
    }

    getFrom(): IFrom {
        return this.parts.from;
    }

    getGroupBy(): Array<string | IExpression> {
        return this.parts.groupBy;
    }

    getHaving(): ICondition | null {
        return this.parts.having;
    }

    getIndexBy(): IIndexBy | null {
        return this.parts.indexBy;
    }

    getJoins(): IJoin[] {
        return this.parts.joins;
    }

    getLimit(): IExpression | number | null {
        return this.parts.limit;
    }

    getOffset(): IExpression | number | null {
        return this.parts.offset;
    }

    getOrderBy(): IOrderBy {
        return this.parts.orderBy;
    }

    /**
     * The parameters of the query, by name; a list is held under its indexes.
     */
    getParams(): IBoundParams {
        return this.parts.params;
    }

    getResultCallback(): IResultCallback | null {
        return this.parts.resultCallback;
    }

    getSelect(): ISelect {
        return this.parts.select;
    }

    getSelectOption(): string | null {
        return this.parts.selectOption;
    }

    /**
     * The tables of the `FROM` by alias, every name in the `{{ }}` notation.
     *
     * @throws LogicError when the query has no connection
     */
    getTablesUsedInFrom(): Map<string, string | IExpression> {
        const quoter = this.connection().getQuoter();
        const tables = new Map<string, string | IExpression>();

        for (const [alias, table] of this.parts.from) {
            for (const [cleanAlias, cleanTable] of quoter.cleanUpTableNames(typeof alias === 'number' ? [table] : { [alias]: table })) {
                tables.set(cleanAlias, cleanTable);
            }
        }

        return tables;
    }

    getUnions(): IUnion[] {
        return this.parts.unions;
    }

    getWhere(): ICondition | null {
        return this.parts.where;
    }

    /**
     * The columns the rows are grouped by: `'a, b'`, `['a', 'b']`, an expression.
     */
    groupBy(columns: unknown[] | string | IExpression): this {
        this.parts.groupBy = [...this.normalizeExpressions(columns).values()] as Array<string | IExpression>;

        return this;
    }

    /**
     * Set the `HAVING` condition.
     *
     * @throws LogicError when the query already has one
     */
    having(condition: ICondition | null, params: IParams = {}): this {
        if (this.parts.having !== null) {
            throw new LogicError('The `having` condition was set earlier. Use the `setHaving()`, `andHaving()` or `orHaving()` method.');
        }

        this.parts.having = condition;

        return this.addParams(params);
    }

    /**
     * Set what the rows are indexed by: the name of a column, or what gives the key of a row. `all()` and `column()`
     * then give a `Map` by key.
     */
    indexBy(column: IIndexBy | null): this {
        this.parts.indexBy = column;

        return this;
    }

    /**
     * @param table a name with or without its alias (`'post p'`), `{ alias: table }`, `{ alias: subQuery }`
     * @param on a condition; in hash format a string value is the name of a column: `{ 'p.userId': 'u.id' }`
     */
    innerJoin(table: unknown, on: ICondition = '', params: IParams = {}): this {
        return this.join(JoinType.INNER, table, on, params);
    }

    /**
     * @param type the join as it is written in the SQL: `INNER JOIN`, `CROSS JOIN`…
     */
    join(type: string, table: unknown, on: ICondition = '', params: IParams = {}): this {
        this.parts.joins.push([type, table, on]);

        return this.addParams(params);
    }

    leftJoin(table: unknown, on: ICondition = '', params: IParams = {}): this {
        return this.join(JoinType.LEFT, table, on, params);
    }

    /**
     * @param limit a whole number, zero or more, or an expression that writes one; anything else limits nothing
     */
    limit(limit: IExpression | number | null): this {
        this.parts.limit = limit;

        return this;
    }

    /**
     * The largest value of a column or of a SQL over the rows of the query; `null` when it is no number.
     */
    async max(sql: string): Promise<number | string | null> {
        return this.numeric(await this.queryScalar(`MAX(${sql})`));
    }

    /**
     * The smallest value of a column or of a SQL over the rows of the query; `null` when it is no number.
     */
    async min(sql: string): Promise<number | string | null> {
        return this.numeric(await this.queryScalar(`MIN(${sql})`));
    }

    offset(offset: IExpression | number | null): this {
        this.parts.offset = offset;

        return this;
    }

    /**
     * Run the query and give its first row, through the result callback; `null` when it gives none.
     */
    async one<T = IRow>(): Promise<T | null> {
        const resultCallback = this.parts.resultCallback;
        let one: unknown = null;

        if (this.isExecutionEmulated === false) {
            const row = await (await this.command()).queryOne();

            one = row === null || resultCallback === null ? row : (await resultCallback([row]))[0];
        }

        return one as T | null;
    }

    /**
     * The sorts of the query: `'left'`, `'left DESC, name'`, `{ left: SortDirection.DESC }`, an expression, a list of
     * expressions.
     */
    orderBy(columns: Record<string, SortDirection> | unknown[] | string | IExpression): this {
        this.parts.orderBy = this.normalizeOrderBy(columns);

        return this;
    }

    /**
     * Add a condition to the `HAVING` one, with `OR`.
     */
    orHaving(condition: ICondition, params: IParams = {}): this {
        this.parts.having = this.parts.having === null ? condition : ['or', this.parts.having, condition];

        return this.addParams(params);
    }

    /**
     * Add a condition to the `WHERE` one, with `OR`.
     */
    orWhere(condition: ICondition, params: IParams = {}): this {
        this.parts.where = this.parts.where === null ? condition : ['or', this.parts.where, condition];

        return this.addParams(params);
    }

    /**
     * Set the parameters of the query, in the place of the ones it has.
     */
    params(params: IParams): this {
        this.parts.params = { ...params };

        return this;
    }

    /**
     * The query as the builder is to write it. A query of a model overrides it to apply what it has deferred.
     */
    prepare(builder: QueryBuilder): Query {
        return this;
    }

    /**
     * Set what turns the rows of the query into what it gives.
     */
    resultCallback(resultCallback: IResultCallback | null): this {
        this.parts.resultCallback = resultCallback;

        return this;
    }

    rightJoin(table: unknown, on: ICondition = '', params: IParams = {}): this {
        return this.join(JoinType.RIGHT, table, on, params);
    }

    /**
     * Run the query and give the first column of its first row: `null` when the column is `NULL`, `false` when the
     * query gives no row.
     */
    async scalar(): Promise<unknown> {
        let scalar: unknown = null;

        if (this.isExecutionEmulated === false) {
            scalar = await (await this.command()).queryScalar();
        }

        return scalar;
    }

    /**
     * The columns of the query, in the place of the ones it has: `'id, name'`, `['id', 'name']`, `'id AS i'`,
     * `{ total: 'COUNT(*)' }`, `['id', { total: 'COUNT(*)' }]`, an expression, a sub-query. Nothing selects `*`.
     *
     * @param option what follows `SELECT`: `SQL_CALC_FOUND_ROWS`
     */
    select(columns: unknown, option: string | null = null): this {
        this.parts.select = this.normalizeSelect(columns);
        this.parts.selectOption = option;

        return this;
    }

    /**
     * Set the `HAVING` condition, in the place of the one the query has.
     */
    setHaving(condition: ICondition | null, params: IParams = {}): this {
        this.parts.having = condition;

        return this.addParams(params);
    }

    setJoins(joins: IJoin[]): this {
        this.parts.joins = joins;

        return this;
    }

    setUnions(unions: IUnion[]): this {
        this.parts.unions = unions;

        return this;
    }

    /**
     * Set the `WHERE` condition, in the place of the one the query has.
     */
    setWhere(condition: ICondition | null, params: IParams = {}): this {
        this.parts.where = condition;

        return this.addParams(params);
    }

    shouldEmulateExecution(): boolean {
        return this.isExecutionEmulated;
    }

    /**
     * The sum of a column or of a SQL over the rows of the query, as the server gives it; `null` when it is no
     * number.
     */
    async sum(sql: string): Promise<number | string | null> {
        return this.numeric(await this.queryScalar(`SUM(${sql})`));
    }

    /**
     * @param sql a query, or its SQL
     * @param all `UNION ALL`
     */
    union(sql: IQuery | string, all = false): this {
        this.parts.unions.push({ query: sql, all });

        return this;
    }

    /**
     * Set the `WHERE` condition.
     *
     * @throws LogicError when the query already has one
     */
    where(condition: ICondition | null, params: IParams = {}): this {
        if (this.parts.where !== null) {
            throw new LogicError('The `where` condition was set earlier. Use the `setWhere()`, `andWhere()` or `orWhere()` method.');
        }

        this.parts.where = condition;

        return this.addParams(params);
    }

    /**
     * A copy of the query: its parts can be set without changing the ones of this query.
     */
    protected clone(): this {
        const clone = Object.assign(Object.create(Object.getPrototypeOf(this) as object) as this, this);

        clone.parts = { ...this.parts };

        return clone;
    }

    /**
     * The command that runs the query, once the query has what it awaits before it is built.
     */
    protected async command(): Promise<Command> {
        await this.beforeExecution();

        return this.createCommand();
    }

    /**
     * The connection of the query.
     *
     * @throws LogicError when the query has none
     */
    protected connection(): Connection {
        if (this.db === null) {
            throw new LogicError('The query has no connection: it builds a SQL, it cannot be run.');
        }

        return this.db;
    }

    /**
     * The rows as the query gives them: through the result callback, in a list, or by key when the query has an
     * index.
     */
    protected async index<T>(rows: IRow[]): Promise<T[] | IKeyedList<T>> {
        const { indexBy, resultCallback } = this.parts;
        let indexed: T[] | IKeyedList<T> = [];

        if (rows.length > 0) {
            const keys = indexBy === null ? [] : rows.map((row) => (typeof indexBy === 'string' ? row[indexBy] as string | number : indexBy(row)));
            const results = (resultCallback === null ? rows : await resultCallback(rows)) as T[];

            indexed = keys.length === 0 ? results : new Map(keys.map((key, position) => [key, results[position]]));
        }

        return indexed;
    }

    /**
     * A condition joined to the one a query has: alone when it has none, one more operand when it already is a
     * condition of the operator, `[operator, current, condition]` otherwise. The current condition is never
     * changed: the list it was given in stays as its caller wrote it.
     */
    protected joined(operator: string, current: ICondition | null, condition: ICondition): ICondition {
        let joined: ICondition;

        if (current === null) {
            joined = condition;
        } else if (Array.isArray(current) === true && current[0] !== null && current[0] !== undefined && String(current[0]).toLowerCase() === operator) {
            joined = [...current, condition] as ICondition;
        } else {
            joined = [operator, current, condition];
        }

        return joined;
    }

    /**
     * Add the entries of a list to another one, as `array_merge()` does: an alias takes the new entry in its place,
     * an entry under an index goes to the end.
     */
    protected merge<T>(entries: IKeyedList<T>, added: IKeyedList<T>): void {
        let index = [...entries.keys()].filter((key) => typeof key === 'number').length;

        for (const [key, entry] of added) {
            if (typeof key === 'string') {
                entries.set(key, entry);
            } else {
                while (entries.has(index) === true) {
                    index += 1;
                }
                entries.set(index, entry);
            }
        }
    }

    /**
     * What `from()` and `groupBy()` take, in a keyed list: the items of a list and the entries of a plain object as
     * they are, a string split on its commas, anything else alone.
     */
    protected normalizeExpressions(raw: unknown): IKeyedList {
        return keyedList(typeof raw === 'string' ? this.split(raw) : raw);
    }

    /**
     * The sorts as the query holds them: a direction under each column name, an expression under an index.
     */
    protected normalizeOrderBy(columns: unknown): IOrderBy {
        let orderBy: IOrderBy;

        if (typeof columns === 'string') {
            orderBy = new Map();
            for (const column of this.split(columns)) {
                const matches = SORT_DIRECTION.exec(column);

                if (matches !== null) {
                    orderBy.set(matches[1], matches[2].toLowerCase() === 'desc' ? SortDirection.DESC : SortDirection.ASC);
                } else {
                    orderBy.set(column, SortDirection.ASC);
                }
            }
        } else {
            orderBy = keyedList<SortDirection | IExpression>(columns);
        }

        return orderBy;
    }

    /**
     * The columns as the query holds them: under its alias for `'id AS i'` and `{ i: 'id' }`, under its own name for
     * a plain column — selected twice, it is held once —, under an index for an expression and for what holds a
     * parenthesis.
     */
    protected normalizeSelect(columns: unknown): ISelect {
        const isScalar = typeof columns === 'number' || typeof columns === 'bigint' || typeof columns === 'boolean';
        const select: ISelect = new Map();
        let index = 0;

        for (const [alias, definition] of this.normalizeExpressions(isScalar === true ? [columns] : columns)) {
            const matches = typeof alias === 'number' && typeof definition === 'string' ? SELECT_ALIAS.exec(definition) : null;

            if (typeof alias === 'string') {
                select.set(alias, definition);
            } else if (matches !== null && /^\d+$/.test(matches[2]) === false && matches[2].includes('.') === false) {
                select.set(matches[2], matches[1]);
            } else if (typeof definition === 'string' && definition.includes('(') === false) {
                select.set(definition, definition);
            } else {
                select.set(index, definition);
                index += 1;
            }
        }

        return select;
    }

    /**
     * A scalar the server gives when it is a number — in a number or in a string —, `null` otherwise.
     */
    protected numeric(scalar: unknown): number | string | null {
        return isPhpNumeric(scalar) === true ? scalar as number | string : null;
    }

    /**
     * The scalar a `SELECT` of one expression gives over the rows of the query: `COUNT(*)`, `SUM(price)`. The
     * expression is selected in the place of the columns, without the sorts and the limit; a query that groups, has
     * a `HAVING`, a `UNION` or `DISTINCT` is counted as a sub-query. `null` for a query that reads nothing.
     */
    protected async queryScalar(selectExpression: string | IExpression): Promise<unknown> {
        const { distinct, groupBy, having, unions } = this.parts;
        const hasHaving = having !== null && having !== '' && (Array.isArray(having) === false || having.length > 0)
            && (isPlainObject(having) === false || Object.keys(having).length > 0);
        let scalar: unknown = null;

        if (this.isExecutionEmulated === false && distinct === false && groupBy.length === 0 && hasHaving === false && unions.length === 0) {
            const query = this.clone();

            query.parts.select = new Map([[0, selectExpression]]);
            query.parts.orderBy = new Map();
            query.parts.limit = null;
            query.parts.offset = null;
            scalar = await (await query.command()).queryScalar();
        } else if (this.isExecutionEmulated === false) {
            await this.beforeExecution();

            const db = this.connection();
            const [sql, params] = db.getQueryBuilder().build(new Query(db).select(selectExpression).from({ c: this }));

            scalar = await db.createCommand(sql, params).queryScalar();
        }

        return scalar;
    }

    /**
     * The items of a list written in a string, without the spaces around its commas.
     */
    protected split(list: string): string[] {
        return phpTrim(list).split(LIST_SEPARATOR).filter((item) => item !== '');
    }
}
