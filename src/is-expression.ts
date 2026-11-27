/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { EXPRESSION } from './query.interfaces';
import type { IExpression } from './query.interfaces';

/**
 * Whether a value is an expression — the `instanceof ExpressionInterface` of the PHP: an object that carries the
 * `EXPRESSION` mark.
 */
export function isExpression(value: unknown): value is IExpression {
    return typeof value === 'object' && value !== null && (value as Partial<IExpression>)[EXPRESSION] === true;
}
