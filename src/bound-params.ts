/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { IBoundParams } from './query.interfaces';

/**
 * Whether a name is taken among the bound parameters — the `isset($params[$name])` of the PHP: a name bound to `null`
 * is free.
 */
export function isBound(params: IBoundParams, name: string): boolean {
    return params[name] !== undefined && params[name] !== null;
}

/**
 * Add the values of a list to the bound parameters, after the ones already held under an index — the
 * `array_merge($params, $list)` of the PHP.
 */
export function appendList(params: IBoundParams, values: unknown[]): void {
    const offset = Object.keys(params).filter((name) => /^\d+$/.test(name) === true).length;

    values.forEach((value, index) => {
        params[String(offset + index)] = value;
    });
}

/**
 * Add other parameters to the bound ones — the `array_merge($params, $merged)` of the PHP: a name takes the new
 * value, what is held under an index goes after the ones already held under one.
 */
export function mergeParams(params: IBoundParams, merged: IBoundParams): void {
    for (const [name, value] of Object.entries(merged)) {
        if (/^\d+$/.test(name) === true) {
            appendList(params, [value]);
        } else {
            params[name] = value;
        }
    }
}

/**
 * Put other parameters in the place of the bound ones, in the same object — the `$params = $built` of the PHP on a
 * reference: the builder that was given the object sees what a sub-query has bound.
 */
export function replaceParams(params: IBoundParams, replacement: IBoundParams): void {
    if (params !== replacement) {
        for (const name of Object.keys(params)) {
            delete params[name];
        }
        for (const [name, value] of Object.entries(replacement)) {
            params[name] = value;
        }
    }
}
