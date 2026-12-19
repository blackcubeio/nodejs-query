/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { EXPRESSION } from '../query.interfaces';
import type { IExpression } from '../query.interfaces';

/**
 * What `AndX` and `OrX` join: a condition in hash or operator format, an expression, a SQL string, or a scalar
 * written as it is.
 */
export type ILogicalOperand = Record<string, unknown> | unknown[] | IExpression | string | number | bigint | boolean;

/**
 * The operands as the PHP takes them: its constructor refuses `null`, with a `TypeError`.
 *
 * @throws TypeError when an operand is none of what a logical condition joins
 */
function checkedOperands(name: string, expressions: unknown[]): ILogicalOperand[] {
    expressions.forEach((expression, index) => {
        const isOperand = (typeof expression === 'object' && expression !== null)
            || typeof expression === 'string'
            || typeof expression === 'number'
            || typeof expression === 'bigint'
            || typeof expression === 'boolean';

        if (isOperand === false) {
            const given = expression === null || expression === undefined ? 'null' : typeof expression;

            throw new TypeError(`${name}: argument #${index + 1} must be a condition, an expression, a string, a number or a boolean, ${given} given`);
        }
    });

    return expressions as ILogicalOperand[];
}

/**
 * Conditions that all hold — the port of `Yiisoft\Db\QueryBuilder\Condition\AndX`:
 * `['and', { active: true }, ['>', 'level', 2]]`. An operand that builds nothing is left out; one operand alone is
 * written without parentheses.
 */
export class AndX implements IExpression {
    readonly [EXPRESSION] = true;

    readonly expressions: ILogicalOperand[];

    constructor(...expressions: unknown[]) {
        this.expressions = checkedOperands('AndX', expressions);
    }

    static fromArrayDefinition(operator: string, operands: unknown[]): AndX {
        return new AndX(...operands);
    }
}

/**
 * Conditions one of which holds — the port of `Yiisoft\Db\QueryBuilder\Condition\OrX`.
 */
export class OrX implements IExpression {
    readonly [EXPRESSION] = true;

    readonly expressions: ILogicalOperand[];

    constructor(...expressions: unknown[]) {
        this.expressions = checkedOperands('OrX', expressions);
    }

    static fromArrayDefinition(operator: string, operands: unknown[]): OrX {
        return new OrX(...operands);
    }
}
