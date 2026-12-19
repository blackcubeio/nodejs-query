/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPlainObject } from '@blackcube/nodejs-php-compat';
import { isExpression } from '../is-expression';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression } from '../query.interfaces';

/**
 * What a `Not` negates: a condition in hash or operator format, an expression, a SQL string, or nothing.
 */
export type INegated = Record<string, unknown> | unknown[] | IExpression | string | null;

/**
 * The negation of a condition — the port of `Yiisoft\Db\QueryBuilder\Condition\Not`: `['not', { active: true }]`.
 * A condition that has its opposite is written as it (`<` for `>=`, `NOT IN` for `IN`, `IS NOT NULL` for `IS NULL`);
 * any other one is written `NOT (…)`.
 */
export class Not implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(readonly condition: INegated) {
    }

    /**
     * @throws InvalidArgumentError without exactly one operand, or when it is not a condition
     */
    static fromArrayDefinition(operator: string, operands: unknown[]): Not {
        if (operands.length !== 1) {
            throw new InvalidArgumentError(`Operator '${operator}' requires exactly one operand.`);
        }

        const condition = operands[0] ?? null;
        const isCondition = Array.isArray(condition) === true
            || isPlainObject(condition) === true
            || isExpression(condition) === true
            || typeof condition === 'string'
            || condition === null;

        if (isCondition === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires condition to be array, string, null or ExpressionInterface.`);
        }

        return new Not(condition as INegated);
    }
}
