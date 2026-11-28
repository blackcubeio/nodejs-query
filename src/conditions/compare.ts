/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isExpression } from '../is-expression';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression } from '../query.interfaces';

/**
 * A column compared to a value — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractCompare`. A `null` value
 * makes `IS NULL` of an `Equals` and `IS NOT NULL` of a `NotEquals`.
 */
export abstract class AbstractCompare implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(
        readonly column: string | IExpression,
        readonly value: unknown,
    ) {
    }

    /**
     * @throws InvalidArgumentError without a column and a value, or when the column is neither a string nor an
     * expression
     */
    static fromArrayDefinition<T extends AbstractCompare>(
        this: new (column: string | IExpression, value: unknown) => T,
        operator: string,
        operands: unknown[],
    ): T {
        if (operands.length < 1) {
            throw new InvalidArgumentError(`Operator '${operator}' requires first operand as column.`);
        }
        if (operands.length < 2) {
            throw new InvalidArgumentError(`Operator '${operator}' requires second operand as value.`);
        }

        const [column, value] = operands;

        if (typeof column !== 'string' && isExpression(column) === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires column to be string or ExpressionInterface.`);
        }

        return new this(column as string | IExpression, value);
    }
}

/**
 * `column = value` — `['=', 'id', 12]`, `{ id: 12 }`.
 */
export class Equals extends AbstractCompare {
}

/**
 * `column <> value` — `['!=', 'id', 12]`, `['<>', 'id', 12]`.
 */
export class NotEquals extends AbstractCompare {
}

/**
 * `column > value`.
 */
export class GreaterThan extends AbstractCompare {
}

/**
 * `column >= value`.
 */
export class GreaterThanOrEqual extends AbstractCompare {
}

/**
 * `column < value`.
 */
export class LessThan extends AbstractCompare {
}

/**
 * `column <= value`.
 */
export class LessThanOrEqual extends AbstractCompare {
}
