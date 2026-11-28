/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { DataType } from './query.enums';
import { EXPRESSION } from './query.interfaces';
import type { IExpression, IParams } from './query.interfaces';

/**
 * A piece of SQL written as it is, never quoted nor escaped — the port of `Yiisoft\Db\Expression\Expression`.
 *
 *     new Expression('NOW()')
 *     new Expression('LOWER([[title]]) = :title', { ':title': 'x' })
 *
 * Its parameters join the ones of the SQL it is built in; a name already taken there is renamed.
 */
export class Expression implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param params by placeholder name, or in a list for the `?` placeholders
     */
    constructor(
        readonly expression: string,
        readonly params: IParams = {},
    ) {
    }

    toString(): string {
        return this.expression;
    }
}

/**
 * A value bound to a SQL with its type — the port of `Yiisoft\Db\Expression\Value\Param`.
 */
export class Param implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(
        readonly value: unknown,
        readonly type: DataType,
    ) {
    }
}

/**
 * A list of values, written in the SQL as a JSON array — the port of `Yiisoft\Db\Expression\Value\ArrayValue`.
 */
export class ArrayValue implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param value the list, or a string that already holds it, or `null`
     * @param type the type of the column, when it has to be told
     */
    constructor(
        readonly value: unknown[] | string | null,
        readonly type: string | null = null,
    ) {
    }
}

/**
 * A value written in the SQL as a JSON — the port of `Yiisoft\Db\Expression\Value\JsonValue`.
 */
export class JsonValue implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param value what to encode, or a string that already holds a JSON object or array, or `null`
     * @param type the type of the column, when it has to be told
     */
    constructor(
        readonly value: unknown,
        readonly type: string | null = null,
    ) {
    }
}

/**
 * The name of a column, quoted where it is written — the port of `Yiisoft\Db\Expression\Value\ColumnName`. It is
 * what a string becomes as the value of the hash condition of a join: `{ 'p.userId': 'u.id' }`.
 */
export class ColumnName implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(readonly name: string) {
    }
}
