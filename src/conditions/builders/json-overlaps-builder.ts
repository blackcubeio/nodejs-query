/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { JsonValue } from '../../expression';
import { isExpression } from '../../is-expression';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import type { JsonOverlaps } from '../overlaps';

/**
 * Writes a `JsonOverlaps` into a SQL: `JSON_OVERLAPS(column, values)`, the values bound as a JSON — the port of
 * `Yiisoft\Db\Mysql\Builder\JsonOverlapsBuilder`.
 */
export class JsonOverlapsBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as JsonOverlaps;
        const column = isExpression(condition.column) === true
            ? this.queryBuilder.buildExpression(condition.column as IExpression)
            : this.queryBuilder.getQuoter().quoteColumnName(condition.column as string);
        const values = isExpression(condition.values) === true ? condition.values as IExpression : new JsonValue(condition.values);

        return `JSON_OVERLAPS(${column}, ${this.queryBuilder.buildExpression(values, params)})`;
    }
}
