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
 * A column within two bounds — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractBetween`:
 * `['between', 'left', 2, 9]`. Both bounds are bound, whatever their type.
 */
export abstract class AbstractBetween implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(
        readonly column: string | IExpression,
        readonly intervalStart: unknown,
        readonly intervalEnd: unknown,
    ) {
    }

    /**
     * @throws InvalidArgumentError without a column and two bounds, or when the column is neither a string nor an
     * expression
     */
    static fromArrayDefinition<T extends AbstractBetween>(
        this: new (column: string | IExpression, intervalStart: unknown, intervalEnd: unknown) => T,
        operator: string,
        operands: unknown[],
    ): T {
        const [column, intervalStart, intervalEnd] = operands;

        if (operands.slice(0, 3).filter((operand) => operand !== null && operand !== undefined).length < 3) {
            throw new InvalidArgumentError(`Operator '${operator}' requires three operands.`);
        }
        if (typeof column !== 'string' && isExpression(column) === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires column to be string or ExpressionInterface.`);
        }

        return new this(column as string | IExpression, intervalStart, intervalEnd);
    }
}

/**
 * `column BETWEEN start AND end`.
 */
export class Between extends AbstractBetween {
}

/**
 * `column NOT BETWEEN start AND end`.
 */
export class NotBetween extends AbstractBetween {
}
