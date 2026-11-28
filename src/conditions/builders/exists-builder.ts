/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import { NotExists } from '../exists';
import type { AbstractExists } from '../exists';

/**
 * Writes an `EXISTS` into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\ExistsBuilder`.
 */
export class ExistsBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AbstractExists;
        const operator = condition.constructor === NotExists ? 'NOT EXISTS' : 'EXISTS';

        return `${operator} ${this.queryBuilder.buildExpression(condition.query, params)}`;
    }
}
