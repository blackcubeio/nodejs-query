/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { phpNumber } from '@blackcube/php-js-toolkit';
import { isExpression } from '../../is-expression';
import { isPlainObject } from '../../iterable';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, ICondition, IExpression, IExpressionBuilder } from '../../query.interfaces';
import { OrX } from '../logical';
import type { AndX, ILogicalOperand } from '../logical';

/**
 * Writes an `AndX` or an `OrX` into a SQL — the port of
 * `Yiisoft\Db\QueryBuilder\Condition\Builder\LogicalBuilder`. What builds nothing is left out; one part alone is
 * written without parentheses; several give `(a) AND (b)`.
 */
export class LogicalBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AndX | OrX;
        const parts = this.buildExpressions(condition.expressions, params);
        let sql = '';

        if (parts.length === 1) {
            sql = parts[0];
        } else if (parts.length > 1) {
            const operator = condition.constructor === OrX ? 'OR' : 'AND';

            sql = `(${parts.join(`) ${operator} (`)})`;
        }

        return sql;
    }

    /**
     * The SQL of every operand: a condition and an expression are built, a string is taken as it is, a number and
     * a boolean are written as PHP writes them (`true` gives `1`, `false` nothing).
     */
    protected buildExpressions(expressions: ILogicalOperand[], params: IBoundParams): string[] {
        const parts: string[] = [];

        for (const expression of expressions) {
            let part: unknown = expression;

            if (Array.isArray(part) === true || isPlainObject(part) === true) {
                part = this.queryBuilder.buildCondition(part as ICondition, params);
            }

            if (isExpression(part) === true) {
                part = this.queryBuilder.buildExpression(part as IExpression, params);
            }

            if (part !== '') {
                parts.push(this.written(part));
            }
        }

        return parts;
    }

    /**
     * A part as PHP writes it when it joins the parts.
     */
    protected written(part: unknown): string {
        let written: string;

        if (typeof part === 'number') {
            written = phpNumber(part);
        } else if (typeof part === 'boolean') {
            written = part === true ? '1' : '';
        } else {
            written = String(part);
        }

        return written;
    }
}
