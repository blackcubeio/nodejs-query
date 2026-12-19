/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isExpression } from '../../is-expression';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import type { Simple } from '../simple';

/**
 * Writes a `Simple` into a SQL: the column, the operator, the value — the port of
 * `Yiisoft\Db\QueryBuilder\Condition\Builder\SimpleBuilder`.
 */
export class SimpleBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as Simple;
        const column = isExpression(condition.column) === true
            ? this.queryBuilder.buildExpression(condition.column as IExpression, params)
            : this.queryBuilder.getQuoter().quoteColumnName(condition.column as string);
        let value: string;

        if (condition.value === null || condition.value === undefined) {
            value = 'NULL';
        } else if (isExpression(condition.value) === true) {
            value = this.queryBuilder.buildExpression(condition.value as IExpression, params);
        } else {
            value = this.queryBuilder.buildValue(condition.value, params);
        }

        return `${column} ${condition.operator} ${value}`;
    }
}
