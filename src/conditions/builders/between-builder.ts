/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isExpression } from '../../is-expression';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import { NotBetween } from '../between';
import type { AbstractBetween } from '../between';

/**
 * Writes a `BETWEEN` into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\BetweenBuilder`. Each bound
 * is bound as it is, a number too; a bound that is an expression is built.
 */
export class BetweenBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AbstractBetween;
        const operator = condition.constructor === NotBetween ? 'NOT BETWEEN' : 'BETWEEN';
        const column = isExpression(condition.column) === true
            ? this.queryBuilder.buildExpression(condition.column as IExpression, params)
            : this.queryBuilder.getQuoter().quoteColumnName(condition.column as string);
        const start = this.createPlaceholder(condition.intervalStart, params);
        const end = this.createPlaceholder(condition.intervalEnd, params);

        return `${column} ${operator} ${start} AND ${end}`;
    }

    /**
     * What stands for a bound in the SQL: the SQL of an expression, or the placeholder the bound is bound under.
     */
    protected createPlaceholder(value: unknown, params: IBoundParams): string {
        return isExpression(value) === true
            ? this.queryBuilder.buildExpression(value as IExpression, params)
            : this.queryBuilder.bindParam(value, params);
    }
}
