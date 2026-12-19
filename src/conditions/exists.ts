/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isQuery } from '../is-query';
import { InvalidArgumentError } from '../query.errors';
import { EXPRESSION } from '../query.interfaces';
import type { IExpression, IQuery } from '../query.interfaces';

/**
 * Whether a sub-query gives a row — the port of `Yiisoft\Db\QueryBuilder\Condition\AbstractExists`:
 * `['exists', subQuery]`.
 */
export abstract class AbstractExists implements IExpression {
    readonly [EXPRESSION] = true;

    constructor(readonly query: IQuery) {
    }

    /**
     * @throws InvalidArgumentError when the operand is not a query
     */
    static fromArrayDefinition<T extends AbstractExists>(
        this: new (query: IQuery) => T,
        operator: string,
        operands: unknown[],
    ): T {
        const [query] = operands;

        if (isQuery(query) === false) {
            throw new InvalidArgumentError(`Sub-query for ${operator} operator must be a Query object.`);
        }

        return new this(query as IQuery);
    }
}

/**
 * `EXISTS (sub-query)`.
 */
export class Exists extends AbstractExists {
}

/**
 * `NOT EXISTS (sub-query)`.
 */
export class NotExists extends AbstractExists {
}
