/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { PHP_ASCII_SPACE, phpTrim } from '@blackcube/php-js-toolkit';
import { appendList } from './bound-params';
import { keyedList } from './keyed-list';
import type { IKeyedList } from './keyed-list';
import type { QueryBuilder } from './query-builder';
import { JoinType, SortDirection } from './query.enums';
import { LogicError } from './query.errors';
import { EXPRESSION, QUERY } from './query.interfaces';
import type { IBoundParams, ICondition, IExpression, IJoin, IParams, IQuery, IUnion } from './query.interfaces';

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
}

/**
 * The parts of a `SELECT`, set one method after the other — the port of `Yiisoft\Db\Query\Query`. The query builder
 * writes its SQL; a query is also an expression, built as a sub-query where a table, a column or a condition takes
 * one.
 *
 *     new Query()
 *         .select(['id', { total: 'COUNT(*)' }])
 *         .from({ c: '{{%contents}}' })
 *         .andWhere({ active: true })
 *         .orderBy({ left: SortDirection.ASC })
 *         .limit(10)
 *
 * Where the PHP keys an array by alias, a plain object is given: alone, or among the items of a list.
 */
export class Query implements IQuery {
    readonly [EXPRESSION] = true;

    readonly [QUERY] = true;

    private readonly parts: IQueryParts = {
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
    };

    private isExecutionEmulated = false;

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
     * Add a condition to the `HAVING` one, with `AND`.
     */
    andHaving(condition: ICondition, params: IParams = {}): this {
        this.parts.having = this.joined('and', this.parts.having, condition);

        return this.addParams(params);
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
     * Add a condition to the `WHERE` one, with `AND`: alone on a query without a condition, `['and', …]` otherwise —
     * one more operand when the condition is already an `and`.
     */
    andWhere(condition: ICondition, params: IParams = {}): this {
        this.parts.where = this.joined('and', this.parts.where, condition);

        return this.addParams(params);
    }

    distinct(value = true): this {
        this.parts.distinct = value;

        return this;
    }

    /**
     * Make the query read nothing when it is run: it gives no row, without a call to the database.
     */
    emulateExecution(value = true): this {
        this.isExecutionEmulated = value;

        return this;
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

    getSelect(): ISelect {
        return this.parts.select;
    }

    getSelectOption(): string | null {
        return this.parts.selectOption;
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

    offset(offset: IExpression | number | null): this {
        this.parts.offset = offset;

        return this;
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

    rightJoin(table: unknown, on: ICondition = '', params: IParams = {}): this {
        return this.join(JoinType.RIGHT, table, on, params);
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
     * The items of a list written in a string, without the spaces around its commas.
     */
    protected split(list: string): string[] {
        return phpTrim(list).split(LIST_SEPARATOR).filter((item) => item !== '');
    }
}
