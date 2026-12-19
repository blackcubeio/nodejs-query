/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPlainObject } from '@blackcube/nodejs-php-compat';
import { isExpression } from '../../is-expression';
import type { QueryBuilder } from '../../query-builder';
import type { IBoundParams, ICondition, IExpression, IExpressionBuilder } from '../../query.interfaces';
import { Between, NotBetween } from '../between';
import type { AbstractBetween } from '../between';
import {
    Equals,
    GreaterThan,
    GreaterThanOrEqual,
    LessThan,
    LessThanOrEqual,
    NotEquals,
} from '../compare';
import type { AbstractCompare } from '../compare';
import { Exists, NotExists } from '../exists';
import type { AbstractExists } from '../exists';
import { In, NotIn } from '../in';
import type { AbstractIn } from '../in';
import { Like, NotLike } from '../like';
import type { AbstractLike } from '../like';
import { Not } from '../not';
import type { INegated } from '../not';

const COMPARE_OPPOSITES = new Map<unknown, typeof Equals>([
    [LessThan, GreaterThanOrEqual],
    [LessThanOrEqual, GreaterThan],
    [GreaterThan, LessThanOrEqual],
    [GreaterThanOrEqual, LessThan],
    [Equals, NotEquals],
    [NotEquals, Equals],
]);

const IN_OPPOSITES = new Map<unknown, typeof In>([
    [In, NotIn],
    [NotIn, In],
]);

const BETWEEN_OPPOSITES = new Map<unknown, typeof Between>([
    [Between, NotBetween],
    [NotBetween, Between],
]);

const EXISTS_OPPOSITES = new Map<unknown, typeof Exists>([
    [Exists, NotExists],
    [NotExists, Exists],
]);

const LIKE_OPPOSITES = new Map<unknown, typeof Like>([
    [Like, NotLike],
    [NotLike, Like],
]);

/**
 * Writes a `Not` into a SQL — the port of `Yiisoft\Db\QueryBuilder\Condition\Builder\NotBuilder`. A condition that
 * has its opposite is written as it; any other one is written `NOT (…)`; a condition that builds nothing gives
 * nothing.
 */
export class NotBuilder implements IExpressionBuilder {
    private readonly queryBuilder: QueryBuilder;

    constructor(queryBuilder: QueryBuilder) {
        this.queryBuilder = queryBuilder;
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        const negated = (expression as Not).condition;
        const condition = Array.isArray(negated) === true || isPlainObject(negated) === true
            ? this.queryBuilder.createConditionFromArray(negated as unknown[] | Record<string, unknown>)
            : negated as IExpression | string | null;
        let sql = '';

        if (condition !== null && condition !== undefined && condition !== '') {
            const opposite = isExpression(condition) === true ? this.createNegatedCondition(condition as IExpression) : null;

            if (opposite !== null && opposite !== undefined) {
                sql = this.queryBuilder.buildCondition(opposite as ICondition, params);
            } else {
                const inner = this.queryBuilder.buildCondition(condition, params);

                sql = inner === '' ? '' : `NOT (${inner})`;
            }
        }

        return sql;
    }

    /**
     * The opposite of a condition, when it has one: `>=` for `<`, `NOT IN` for `IN`, the negated condition of a
     * `Not`…
     *
     * @returns `null` when the condition has no opposite
     */
    protected createNegatedCondition(condition: IExpression): INegated {
        const conditionClass = condition.constructor;
        let opposite: INegated = null;

        if (COMPARE_OPPOSITES.has(conditionClass) === true) {
            const compare = condition as AbstractCompare;
            const oppositeClass = COMPARE_OPPOSITES.get(conditionClass) as typeof Equals;

            opposite = new oppositeClass(compare.column, compare.value);
        } else if (IN_OPPOSITES.has(conditionClass) === true) {
            const among = condition as AbstractIn;
            const oppositeClass = IN_OPPOSITES.get(conditionClass) as typeof In;

            opposite = new oppositeClass(among.column, among.values);
        } else if (BETWEEN_OPPOSITES.has(conditionClass) === true) {
            const between = condition as AbstractBetween;
            const oppositeClass = BETWEEN_OPPOSITES.get(conditionClass) as typeof Between;

            opposite = new oppositeClass(between.column, between.intervalStart, between.intervalEnd);
        } else if (EXISTS_OPPOSITES.has(conditionClass) === true) {
            const exists = condition as AbstractExists;
            const oppositeClass = EXISTS_OPPOSITES.get(conditionClass) as typeof Exists;

            opposite = new oppositeClass(exists.query);
        } else if (LIKE_OPPOSITES.has(conditionClass) === true) {
            const like = condition as AbstractLike;
            const oppositeClass = LIKE_OPPOSITES.get(conditionClass) as typeof Like;

            opposite = new oppositeClass(like.column, like.value, like.caseSensitive, like.escape, like.mode, like.conjunction);
        } else if (conditionClass === Not) {
            opposite = (condition as Not).condition;
        }

        return opposite;
    }
}
