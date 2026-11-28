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
 * A column, an operator and a value, written in that order — the port of
 * `Yiisoft\Db\QueryBuilder\Condition\Simple`. It is what an operator without a class of its own makes:
 * `['regexp', 'title', '^a']` gives `title REGEXP :qp0`.
 */
export class Simple implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(
        readonly column: string | IExpression,
        readonly operator: string,
        readonly value: unknown,
    ) {
    }

    /**
     * @throws InvalidArgumentError without a column and a value, or when the column is neither a string nor an
     * expression
     */
    static fromArrayDefinition(operator: string, operands: unknown[]): Simple {
        const [column, value] = operands;

        if (column === null || column === undefined || operands.length < 2) {
            throw new InvalidArgumentError(`Operator '${operator}' requires two operands.`);
        }
        if (typeof column !== 'string' && isExpression(column) === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires column to be string or ExpressionInterface.`);
        }

        return new Simple(column as string | IExpression, operator, value);
    }
}
