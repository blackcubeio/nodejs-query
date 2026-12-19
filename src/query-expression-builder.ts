/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { replaceParams } from './bound-params';
import type { Query } from './query';
import type { QueryBuilder } from './query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from './query.interfaces';

/**
 * Writes a query into a SQL as a sub-query, between parentheses — the port of
 * `Yiisoft\Db\Query\QueryExpressionBuilder`. Its parameters join the bound ones, and what it binds itself is named
 * after them.
 */
export class QueryExpressionBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const [sql, built] = this.queryBuilder.build(expression as Query, params);

        replaceParams(params, built);

        return `(${sql})`;
    }
}
