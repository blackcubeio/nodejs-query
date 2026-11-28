/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isExpression } from '../../is-expression';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import {
    Equals,
    GreaterThan,
    GreaterThanOrEqual,
    LessThan,
    LessThanOrEqual,
    NotEquals,
} from '../compare';
import type { AbstractCompare } from '../compare';

const OPERATORS = new Map<unknown, string>([
    [Equals, '='],
    [NotEquals, '<>'],
    [GreaterThan, '>'],
    [GreaterThanOrEqual, '>='],
    [LessThan, '<'],
    [LessThanOrEqual, '<='],
]);

/**
 * Writes a comparison into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\CompareBuilder`. A `null`
 * value gives `IS NULL` for `=`, `IS NOT NULL` for `<>`.
 */
export class CompareBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AbstractCompare;
        const column = isExpression(condition.column) === true
            ? this.queryBuilder.buildExpression(condition.column as IExpression, params)
            : this.queryBuilder.getQuoter().quoteColumnName(condition.column as string);
        const operator = OPERATORS.get(condition.constructor) as string;
        let sql: string;

        if (condition.value !== null && condition.value !== undefined) {
            sql = `${column} ${operator} ${this.queryBuilder.buildValue(condition.value, params)}`;
        } else if (operator === '=') {
            sql = `${column} IS NULL`;
        } else if (operator === '<>') {
            sql = `${column} IS NOT NULL`;
        } else {
            sql = `${column} ${operator} NULL`;
        }

        return sql;
    }
}
