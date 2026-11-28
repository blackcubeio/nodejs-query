/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { phpNumber } from '@blackcube/php-js-toolkit';
import { Param } from '../../expression';
import { isExpression } from '../../is-expression';
import { isIterable, iterableValues } from '../../iterable';
import type { QueryBuilder } from '../../query-builder';
import { DataType, LikeConjunction, LikeMode } from '../../query.enums';
import type { IBoundParams, IExpression, IExpressionBuilder } from '../../query.interfaces';
import { NotLike } from '../like';
import type { AbstractLike } from '../like';

/**
 * The condition of a `LIKE` without a value: false. A `NOT LIKE` without a value is no condition.
 */
const NEVER = '0=1';

/**
 * What a value escapes so that a `LIKE` reads it as it is written.
 */
const ESCAPED_CHARACTERS = /[%_\\]/g;

/**
 * Writes a `LIKE` into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\LikeBuilder` and of
 * `Yiisoft\Db\Mysql\Builder\LikeBuilder`.
 *
 * A value is bound as a string with its wildcards, `%`, `_` and `\` escaped; a case-sensitive comparison is done
 * on the `BINARY` column; several values give one `LIKE` each.
 */
export class LikeBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const condition = expression as AbstractLike;
        const isNot = condition.constructor === NotLike;
        const operator = isNot === true ? 'NOT LIKE' : 'LIKE';
        let values: unknown[] = [];
        let sql: string;

        if (condition.value !== null && condition.value !== undefined) {
            values = isIterable(condition.value) === true ? iterableValues(condition.value) : [condition.value];
        }

        if (values.length === 0) {
            sql = isNot === true ? '' : NEVER;
        } else {
            const column = this.prepareColumn(condition, params);
            const parts = values.map((value) => `${column} ${operator} ${this.preparePlaceholderName(value, condition, params)}`);

            sql = parts.join(condition.conjunction === LikeConjunction.OR ? ' OR ' : ' AND ');
        }

        return sql;
    }

    /**
     * The column as it is written in the SQL, `BINARY` for a case-sensitive comparison.
     */
    protected prepareColumn(condition: AbstractLike, params: IBoundParams): string {
        const column = isExpression(condition.column) === true
            ? this.queryBuilder.buildExpression(condition.column as IExpression, params)
            : this.queryBuilder.getQuoter().quoteColumnName(condition.column as string);

        return condition.caseSensitive === true ? `BINARY ${column}` : column;
    }

    /**
     * What stands for a value in the SQL: the SQL of an expression, or the placeholder the value is bound under with
     * its wildcards.
     */
    protected preparePlaceholderName(value: unknown, condition: AbstractLike, params: IBoundParams): string {
        let placeholder: string;

        if (isExpression(value) === true) {
            placeholder = this.queryBuilder.buildExpression(value as IExpression, params);
        } else {
            let text = typeof value === 'number' ? phpNumber(value) : String(value);

            if (typeof value === 'string' && condition.escape === true) {
                text = text.replace(ESCAPED_CHARACTERS, (character) => `\\${character}`);
            }

            if (condition.mode === LikeMode.CONTAINS) {
                text = `%${text}%`;
            } else if (condition.mode === LikeMode.STARTS_WITH) {
                text = `${text}%`;
            } else if (condition.mode === LikeMode.ENDS_WITH) {
                text = `%${text}`;
            }

            placeholder = this.queryBuilder.bindParam(new Param(text, DataType.STRING), params);
        }

        return placeholder;
    }
}
