/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPlainObject } from '@blackcube/nodejs-php-compat';
import { isExpression } from './is-expression';

/**
 * What a list keyed by alias holds, in its order: under an alias, or under an index when it has none.
 */
export type IKeyedList<T = unknown> = Map<string | number, T>;

/**
 * The columns, the tables or the sorts of a query, in the one array of the PHP — entries under an integer and
 * entries under an alias, in the order they are written:
 *
 *     ['id', 'name']                  // two entries without an alias
 *     { total: 'COUNT(*)' }           // one entry under `total`
 *     ['id', { total: 'COUNT(*)' }]   // the PHP `['id', 'total' => 'COUNT(*)']`
 *
 * A plain object, alone or among the items of a list, gives its entries by key; anything else is an entry under the
 * next index.
 */
export function keyedList<T = unknown>(value: unknown): IKeyedList<T> {
    const entries: IKeyedList<T> = new Map();
    const items = Array.isArray(value) === true ? value as unknown[] : [value];
    let index = 0;

    for (const item of items) {
        if (isPlainObject(item) === true && isExpression(item) === false) {
            for (const [key, member] of Object.entries(item)) {
                entries.set(key, member as T);
            }
        } else {
            entries.set(index, item as T);
            index += 1;
        }
    }

    return entries;
}
