/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { QUERY } from './query.interfaces';
import type { IQuery } from './query.interfaces';

/**
 * Whether a value is a query — the `instanceof QueryInterface` of the PHP: an object that carries the `QUERY` mark.
 */
export function isQuery(value: unknown): value is IQuery {
    return typeof value === 'object' && value !== null && (value as Partial<IQuery>)[QUERY] === true;
}
