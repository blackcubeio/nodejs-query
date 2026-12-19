/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPlainObject, phpIterableValues } from '@blackcube/nodejs-php-compat';
import { isExpression } from '../../is-expression';
import { isQuery } from '../../is-query';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder, IQuery } from '../../query.interfaces';
import { NotIn } from '../in';
import type { AbstractIn } from '../in';

const IN = 'IN';

const NOT_IN = 'NOT IN';

/**
 * The condition of an `IN` without a value: false. A `NOT IN` without a value is no condition.
 */
const NEVER = '0=1';

/**
 * Writes an `IN` into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\InBuilder`.
 *
 * One value gives `column=value`, `column<>value`; a `null` among the values gives `OR column IS NULL`,
 * `AND column IS NOT NULL`; several columns give `(a, b) IN ((1, 2), (3, 4))`; a query gives `column IN (SELECT …)`.
 */
export class InBuilder implements IExpressionBuilder {
    protected readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AbstractIn;
        const operator = condition.constructor === NotIn ? NOT_IN : IN;
        const values = condition.values;
        let column: string | IExpression | Array<string | IExpression>;
        let sql: string;

        if (typeof condition.column === 'string' || isExpression(condition.column) === true) {
            column = condition.column as string | IExpression;
        } else {
            column = phpIterableValues(condition.column) as Array<string | IExpression>;
        }

        if (Array.isArray(column) === true && (column as unknown[]).length === 0) {
            sql = operator === IN ? NEVER : '';
        } else {
            if (isExpression(column) === true) {
                column = this.queryBuilder.buildExpression(column as IExpression);
            }

            if (isQuery(values) === true) {
                sql = this.buildSubqueryInCondition(operator, column as string | Array<string | IExpression>, values as IQuery, params);
            } else if (Array.isArray(column) === true && (column as unknown[]).length > 1) {
                sql = this.buildCompositeInCondition(operator, column as Array<string | IExpression>, values, params);
            } else {
                let single = Array.isArray(column) === true ? (column as Array<string | IExpression>)[0] : column;

                if (isExpression(single) === true) {
                    single = this.queryBuilder.buildExpression(single as IExpression);
                }
                sql = this.buildColumnInCondition(operator, single as string, values, params);
            }
        }

        return sql;
    }

    /**
     * The condition of one column among a list of values.
     */
    protected buildColumnInCondition(operator: string, column: string, values: unknown, params: IBoundParams): string {
        const list = phpIterableValues(values);
        const rawValues = Array.isArray(values) === true || isPlainObject(values) === true ? list : this.rawValues(list);
        let nullCondition: string | null = null;
        let nullConditionOperator: string | null = null;
        let sql: string;

        if (rawValues.some((value) => value === null || value === undefined) === true) {
            nullCondition = this.getNullCondition(operator, column);
            nullConditionOperator = operator === IN ? 'OR' : 'AND';
        }

        const sqlValues = this.buildValues(column, list, params);

        if (sqlValues.length === 0) {
            sql = nullCondition ?? (operator === IN ? NEVER : '');
        } else {
            const quotedColumn = this.queryBuilder.getQuoter().quoteColumnName(column);

            if (sqlValues.length > 1) {
                sql = `${quotedColumn} ${operator} (${sqlValues.join(', ')})`;
            } else {
                sql = `${quotedColumn}${operator === IN ? '=' : '<>'}${sqlValues[0]}`;
            }

            if (nullCondition !== null && nullConditionOperator !== null) {
                sql = `${sql} ${nullConditionOperator} ${nullCondition}`;
            }
        }

        return sql;
    }

    /**
     * The values as they are written in the SQL. A value that is a row gives the one of the column; `null` is left
     * out.
     */
    protected buildValues(column: string, values: unknown[], params: IBoundParams): string[] {
        const sqlValues: string[] = [];

        for (const item of values) {
            let value = item;

            if (Array.isArray(value) === true || isPlainObject(value) === true) {
                value = (value as Record<string, unknown>)[column] ?? null;
            }

            if (value !== null && value !== undefined) {
                sqlValues.push(this.queryBuilder.buildValue(value, params));
            }
        }

        return sqlValues;
    }

    /**
     * The condition of one or several columns among the rows of a sub-query.
     */
    protected buildSubqueryInCondition(
        operator: string,
        columns: string | Array<string | IExpression>,
        values: IQuery,
        params: IBoundParams,
    ): string {
        const subQuery = this.queryBuilder.buildExpression(values, params);
        let sql = '';

        if (Array.isArray(columns) === true) {
            const preparedColumns = (columns as Array<string | IExpression>).map((column) => (isExpression(column) === true
                ? this.queryBuilder.buildExpression(column as IExpression)
                : this.queryBuilder.getQuoter().quoteColumnName(column as string)));

            sql = `(${preparedColumns.join(', ')}) ${operator} ${subQuery}`;
        } else if ((columns as string).includes('(') === false) {
            sql = `${this.queryBuilder.getQuoter().quoteColumnName(columns as string)} ${operator} ${subQuery}`;
        }

        return sql;
    }

    /**
     * The condition of several columns among rows: `(a, b) IN ((1, 2), (3, 4))`. A row gives its values by column
     * name, `NULL` for a column it does not have.
     */
    protected buildCompositeInCondition(
        operator: string,
        columns: Array<string | IExpression>,
        values: unknown,
        params: IBoundParams,
    ): string {
        const rows: string[] = [];
        let sql: string;

        for (const value of phpIterableValues(values)) {
            const row = columns.map((column) => {
                const name = isExpression(column) === true ? this.queryBuilder.buildExpression(column as IExpression) : column as string;
                const item = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : null;

                return item !== null && item !== undefined ? this.queryBuilder.buildValue(item, params) : 'NULL';
            });

            rows.push(`(${row.join(', ')})`);
        }

        if (rows.length === 0) {
            sql = operator === IN ? NEVER : '';
        } else {
            const sqlColumns = columns.map((column) => {
                let sqlColumn: string;

                if (isExpression(column) === true) {
                    sqlColumn = this.queryBuilder.buildExpression(column as IExpression);
                } else if ((column as string).includes('(') === false) {
                    sqlColumn = this.queryBuilder.getQuoter().quoteColumnName(column as string);
                } else {
                    sqlColumn = column as string;
                }

                return sqlColumn;
            });

            sql = `(${sqlColumns.join(', ')}) ${operator} (${rows.join(', ')})`;
        }

        return sql;
    }

    /**
     * `column IS NULL` for an `IN`, `column IS NOT NULL` for a `NOT IN`.
     */
    protected getNullCondition(operator: string, column: string): string {
        const quotedColumn = this.queryBuilder.getQuoter().quoteColumnName(column);

        return operator === IN ? `${quotedColumn} IS NULL` : `${quotedColumn} IS NOT NULL`;
    }

    /**
     * The values of an iterable that is not a list, its rows opened: where a `null` is looked for.
     */
    protected rawValues(values: unknown[]): unknown[] {
        const rawValues: unknown[] = [];

        for (const value of values) {
            if (Array.isArray(value) === true || isPlainObject(value) === true) {
                rawValues.push(...phpIterableValues(value));
            } else {
                rawValues.push(value);
            }
        }

        return rawValues;
    }
}
