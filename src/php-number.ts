/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { phpFloat } from './php-float';

/**
 * The first value past the integers of PHP: 2^63.
 */
const INTEGER_LIMIT = 2 ** 63;

/**
 * The number a string starts with, as PHP reads it when it casts the string to an integer: `12abc`, ` 12`, `1e3abc`.
 */
const LEADING_NUMBER = /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

/**
 * Whether PHP would hold this number in an integer: a whole number within its 64 bits. PHP tells an integer from a
 * float, JavaScript has one type for both: a whole number is taken as an integer.
 */
export function isPhpInteger(value: number): boolean {
    return Number.isInteger(value) === true && value >= -INTEGER_LIMIT && value < INTEGER_LIMIT;
}

/**
 * A number written as PHP writes it when it casts it to a string: all the digits of an integer, 14 significant
 * digits of a float.
 */
export function phpNumber(value: number): string {
    return isPhpInteger(value) === true ? BigInt(value).toString() : phpFloat(value);
}

/**
 * A value cast to an integer and written, as `(string) (int) $value` does: a float loses its fraction, a string gives
 * the number it starts with, anything else that is not a number gives `0` or `1`.
 */
export function phpInteger(value: unknown): string {
    let integer = 0n;

    if (typeof value === 'bigint') {
        integer = value;
    } else if (typeof value === 'number' && Number.isFinite(value) === true) {
        integer = BigInt(Math.trunc(value));
    } else if (typeof value === 'boolean') {
        integer = value === true ? 1n : 0n;
    } else if (typeof value === 'string') {
        const leading = LEADING_NUMBER.exec(value);
        if (leading !== null) {
            integer = BigInt(Math.trunc(Number(leading[0])));
        }
    }

    return integer.toString();
}

/**
 * Whether PHP takes a value as true: everything but `false`, `0`, an empty string, `'0'`, `null` and an empty list.
 */
export function isPhpTruthy(value: unknown): boolean {
    const isFalsy = value === false
        || value === 0
        || value === 0n
        || value === ''
        || value === '0'
        || value === null
        || value === undefined
        || (Array.isArray(value) === true && (value as unknown[]).length === 0);

    return isFalsy === false;
}
