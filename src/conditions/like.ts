/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpInteger, isPhpTruthy } from '@blackcube/php-js-toolkit';
import { isExpression } from '../is-expression';
import { isIterable, isPlainObject } from '../iterable';
import { LikeConjunction, LikeMode } from '../query.enums';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression, ILikeOptions } from '../query.interfaces';

const DEFAULT_ESCAPE = true;

const DEFAULT_MODE = LikeMode.CONTAINS;

const DEFAULT_CONJUNCTION = LikeConjunction.AND;

/**
 * A column that looks like a value — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractLike`. Several values
 * make one `LIKE` each, joined by the conjunction; the options follow the value:
 *
 *     ['like', 'title', 'cube']
 *     ['like', 'path', 'blog/%', { escape: false, mode: LikeMode.CUSTOM }]
 */
export abstract class AbstractLike implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param value a string, an integer, an expression or a list of them; `null` and an empty list make a condition
     * that is false for `Like`, no condition for `NotLike`
     * @param caseSensitive `true` compares as `BINARY`, `null` leaves it to the collation of the column
     * @param escape whether `%`, `_` and `\` of a value are escaped
     */
    constructor(
        readonly column: string | IExpression,
        readonly value: unknown,
        readonly caseSensitive: boolean | null = null,
        readonly escape: boolean = DEFAULT_ESCAPE,
        readonly mode: LikeMode = DEFAULT_MODE,
        readonly conjunction: LikeConjunction = DEFAULT_CONJUNCTION,
    ) {
    }

    /**
     * @param operands the column, the value, then the options in a plain object
     * @throws InvalidArgumentError without a column and a value, or when one of them or an option is not what a
     * `LIKE` takes
     */
    static fromArrayDefinition<T extends AbstractLike>(
        this: new (
            column: string | IExpression,
            value: unknown,
            caseSensitive: boolean | null,
            escape: boolean,
            mode: LikeMode,
            conjunction: LikeConjunction,
        ) => T,
        operator: string,
        operands: unknown[],
    ): T {
        const [column, value] = operands;
        const options = (isPlainObject(operands[2]) === true ? operands[2] : {}) as Record<keyof ILikeOptions, unknown>;

        if (column === null || column === undefined || value === null || value === undefined) {
            throw new InvalidArgumentError(`Operator '${operator}' requires two operands.`);
        }

        let mode = DEFAULT_MODE;

        if (options.mode !== null && options.mode !== undefined) {
            if (Object.values(LikeMode).includes(options.mode as LikeMode) === false) {
                throw new InvalidArgumentError(`Operator "${operator}" requires "mode" to be an instance of LikeMode. Got ${typeof options.mode}.`);
            }
            mode = options.mode as LikeMode;
        }

        let conjunction = DEFAULT_CONJUNCTION;

        if (options.conjunction !== null && options.conjunction !== undefined) {
            if (Object.values(LikeConjunction).includes(options.conjunction as LikeConjunction) === false) {
                throw new InvalidArgumentError(`Operator "${operator}" requires "conjunction" to be an instance of LikeConjunction. Got ${typeof options.conjunction}.`);
            }
            conjunction = options.conjunction as LikeConjunction;
        }

        if (typeof column !== 'string' && isExpression(column) === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires column to be string or ExpressionInterface.`);
        }

        const isValue = typeof value === 'string'
            || typeof value === 'bigint'
            || (typeof value === 'number' && isPhpInteger(value) === true)
            || isIterable(value) === true
            || isExpression(value) === true;

        if (isValue === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires value to be string, int, iterable or ExpressionInterface.`);
        }

        return new this(
            column as string | IExpression,
            value,
            options.caseSensitive === null || options.caseSensitive === undefined ? null : isPhpTruthy(options.caseSensitive),
            options.escape === null || options.escape === undefined ? DEFAULT_ESCAPE : isPhpTruthy(options.escape),
            mode,
            conjunction,
        );
    }
}

/**
 * `column LIKE value`.
 */
export class Like extends AbstractLike {
}

/**
 * `column NOT LIKE value`.
 */
export class NotLike extends AbstractLike {
}
