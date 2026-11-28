/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

/**
 * Whether a value is an object written with braces: the associative array of the PHP.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
    const prototype = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined;

    return prototype === Object.prototype || prototype === null;
}

/**
 * Whether the PHP would iterate a value — its `is_iterable()`: a list, a plain object, or any other iterable object
 * (a `Set`, a generator). A string and bytes are values, not lists.
 */
export function isIterable(value: unknown): boolean {
    let iterable = Array.isArray(value) === true || isPlainObject(value) === true;

    if (iterable === false && typeof value === 'object' && value !== null && ArrayBuffer.isView(value) === false) {
        iterable = typeof (value as Partial<Iterable<unknown>>)[Symbol.iterator] === 'function';
    }

    return iterable;
}

/**
 * The values the PHP would iterate, in a list: the items of a list, the values of a plain object, what any other
 * iterable gives. An iterable is read once here, and its list used as often as needed.
 */
export function iterableValues(value: unknown): unknown[] {
    let values: unknown[];

    if (Array.isArray(value) === true) {
        values = value as unknown[];
    } else if (isPlainObject(value) === true) {
        values = Object.values(value as Record<string, unknown>);
    } else {
        values = Array.from(value as Iterable<unknown>);
    }

    return values;
}
