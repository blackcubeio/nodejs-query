/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpIterable } from '@blackcube/nodejs-php-compat';
import { isExpression } from '../is-expression';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression } from '../query.interfaces';

/**
 * A column that shares a value with a list — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractOverlaps`. The
 * relations of a model set it when the column that links two tables holds a list.
 */
export abstract class AbstractOverlaps implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param values a list, a plain object, or an expression
     */
    constructor(
        readonly column: string | IExpression,
        readonly values: unknown,
    ) {
    }

    /**
     * @throws InvalidArgumentError without two operands, or when one of them is not what the condition takes
     */
    static fromArrayDefinition<T extends AbstractOverlaps>(
        this: new (column: string | IExpression, values: unknown) => T,
        operator: string,
        operands: unknown[],
    ): T {
        const [column, values] = operands;

        if (column === null || column === undefined || values === null || values === undefined) {
            throw new InvalidArgumentError(`Operator "${operator}" requires two operands.`);
        }
        if (typeof column !== 'string' && isExpression(column) === false) {
            throw new InvalidArgumentError(`Operator "${operator}" requires column to be string or ExpressionInterface.`);
        }
        if (isPhpIterable(values) === false && isExpression(values) === false) {
            throw new InvalidArgumentError(`Operator "${operator}" requires values to be iterable or ExpressionInterface.`);
        }

        return new this(column as string | IExpression, values);
    }
}

/**
 * A JSON column that shares a value with a list: `JSON_OVERLAPS(column, values)`.
 */
export class JsonOverlaps extends AbstractOverlaps {
}

/**
 * A column of the array type that shares a value with a list. MySQL and MariaDB have no such type: the condition
 * exists, as in the PHP, and no builder writes it.
 */
export class ArrayOverlaps extends AbstractOverlaps {
}
