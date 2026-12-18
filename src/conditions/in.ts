/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpIterable, phpIterableValues } from '@blackcube/nodejs-php-compat';
import { isExpression } from '../is-expression';
import { isQuery } from '../is-query';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression, IQuery } from '../query.interfaces';

/**
 * The column of an `IN`: one, or several for a composite one.
 */
export type IInColumn = string | IExpression | Iterable<string | IExpression>;

/**
 * A column among values — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractIn`. The values are a list or a
 * sub-query; several columns make a composite condition, each value then gives them by name:
 *
 *     ['in', 'id', [1, 2, 3]]
 *     ['in', ['id', 'languageId'], [{ id: 1, languageId: 'fr' }]]
 *     ['in', 'id', subQuery]
 */
export abstract class AbstractIn implements IExpression {
    readonly [EXPRESSION] = true;

    /**
     * @param values an empty list makes a condition that is false for `In`, no condition for `NotIn`
     */
    constructor(
        readonly column: IInColumn,
        readonly values: unknown,
    ) {
    }

    /**
     * @throws InvalidArgumentError without two operands, or when one of them is not what an `IN` takes
     */
    static fromArrayDefinition<T extends AbstractIn>(
        this: new (column: IInColumn, values: unknown) => T,
        operator: string,
        operands: unknown[],
    ): T {
        const [column, values] = operands;

        if (column === null || column === undefined || values === null || values === undefined) {
            throw new InvalidArgumentError(`Operator '${operator}' requires two operands.`);
        }

        let columns: IInColumn;

        if (typeof column === 'string' || isExpression(column) === true) {
            columns = column as string | IExpression;
        } else if (isPhpIterable(column) === true) {
            const items = phpIterableValues(column);

            if (items.some((item) => typeof item !== 'string' && isExpression(item) === false) === true) {
                throw new InvalidArgumentError(`Operator '${operator}' requires column to be string, ExpressionInterface or iterable.`);
            }
            columns = items as Array<string | IExpression>;
        } else {
            throw new InvalidArgumentError(`Operator '${operator}' requires column to be string, ExpressionInterface or iterable.`);
        }

        if (isPhpIterable(values) === false && isQuery(values) === false) {
            throw new InvalidArgumentError(`Operator '${operator}' requires values to be iterable or QueryInterface.`);
        }

        return new this(columns, values as Iterable<unknown> | IQuery);
    }
}

/**
 * `column IN (values)` — `['in', 'id', [1, 2]]`, `{ id: [1, 2] }`.
 */
export class In extends AbstractIn {
}

/**
 * `column NOT IN (values)`.
 */
export class NotIn extends AbstractIn {
}
