/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isDeepStrictEqual } from 'node:util';
import { Equals, NotEquals } from '../src/conditions/compare';
import { In } from '../src/conditions/in';
import { Like } from '../src/conditions/like';
import { AndX } from '../src/conditions/logical';
import { Not } from '../src/conditions/not';
import { Simple } from '../src/conditions/simple';
import { Expression, Param } from '../src/expression';
import { QueryBuilder } from '../src/query-builder';
import { DataType, LikeConjunction, LikeMode } from '../src/query.enums';
import { InvalidArgumentError, NotSupportedError } from '../src/query.errors';
import { EXPRESSION, QUERY } from '../src/query.interfaces';
import type { IBoundParams, ICondition, IExpression, IExpressionBuilder, IQuery } from '../src/query.interfaces';
import { Quoter } from '../src/quoter';
import { fixture } from './support/fixture-helper';

interface IMeasuredSql {
    sql: string;
    params: unknown;
}

interface IMeasuredCondition {
    condition: unknown;
    params?: unknown;
    output?: IMeasuredSql;
    error?: { class: string; message: string };
}

interface IMeasured {
    queries: Record<string, IMeasuredSql>;
    conditions: IMeasuredCondition[];
}

type Mark = Record<string, unknown>;

/**
 * A query of the tests, in the place of the `Query` of the PHP: `ids` is `SELECT id FROM user`, `named` adds
 * `WHERE status = 'x'`.
 */
class SubQuery implements IQuery {
    readonly [EXPRESSION] = true;

    readonly [QUERY] = true;

    constructor(readonly name: string) {
    }
}

class SubQueryBuilder implements IExpressionBuilder {
    constructor(private readonly queryBuilder: QueryBuilder) {
    }

    build(expression: IExpression, params: IBoundParams = {}): string {
        return (expression as SubQuery).name === 'named'
            ? `(SELECT \`id\` FROM \`user\` WHERE \`status\` = ${this.queryBuilder.buildValue('x', params)})`
            : '(SELECT `id` FROM `user`)';
    }
}

/**
 * A value of the fixture, its marks turned into what they stand for: `{ $param: [value, type] }` a `Param`,
 * `{ $expression: [sql, params] }` an `Expression`, `{ $query: name }` a query.
 */
function decode(value: unknown): unknown {
    let decoded = value;

    if (Array.isArray(value) === true) {
        decoded = (value as unknown[]).map(decode);
    } else if (typeof value === 'object' && value !== null) {
        const mark = value as Mark;

        if (Array.isArray(mark.$param) === true) {
            const [paramValue, type] = mark.$param as [unknown, DataType];
            decoded = new Param(decode(paramValue), type);
        } else if (Array.isArray(mark.$expression) === true) {
            const [sql, params] = mark.$expression as [string, Record<string, unknown> | unknown[]];
            decoded = new Expression(sql, decode(params) as Record<string, unknown> | unknown[]);
        } else if (typeof mark.$query === 'string') {
            decoded = new SubQuery(mark.$query);
        } else {
            decoded = Object.fromEntries(Object.entries(mark).map(([key, member]) => [key, decode(member)]));
        }
    }

    return decoded;
}

/**
 * A value the port returns, its objects turned back into marks.
 */
function encode(value: unknown): unknown {
    let encoded = value;

    if (value instanceof Param) {
        encoded = { $param: [encode(value.value), value.type] };
    } else if (value instanceof Expression) {
        encoded = { $expression: [value.expression, encode(value.params)] };
    } else if (Array.isArray(value) === true) {
        encoded = (value as unknown[]).map(encode);
    } else if (typeof value === 'object' && value !== null) {
        encoded = Object.fromEntries(Object.entries(value).map(([key, member]) => [key, encode(member)]));
    }

    return encoded;
}

/**
 * Parameters by name, a list held under its indexes: the shape the port binds them in.
 */
function bound(params: unknown): IBoundParams {
    return Array.isArray(params) === true ? { ...(params as unknown[]) } : { ...(params as IBoundParams) };
}

/**
 * The message of an error without what a port cannot say as the PHP does: the namespace of a class, the name of a
 * type.
 */
function comparable(errorClass: string, message: string): string {
    return errorClass === 'InvalidArgumentError'
        ? message.replace(/Yiisoft\\Db\\QueryBuilder\\Condition\\/g, '').replace(/Got \w+\.$/, 'Got a type.')
        : '';
}

/**
 * What the port gives for a measured condition, in the shape of the fixture.
 */
function outcome(measured: IMeasuredCondition, queryBuilder: QueryBuilder): unknown {
    const params = bound(decode(measured.params ?? {}));
    let output: unknown;

    try {
        const sql = queryBuilder.buildCondition(decode(measured.condition) as ICondition, params);
        output = { sql, params: encode(params) };
    } catch (error: unknown) {
        const errorClass = (error as Error).constructor.name;
        output = { error: errorClass, message: comparable(errorClass, (error as Error).message) };
    }

    return output;
}

/**
 * What the PHP gave for a measured condition: its bound parameters by name, the class of its error under the name
 * the port gives it.
 */
function expected(measured: IMeasuredCondition): unknown {
    let output: unknown;

    if (measured.error !== undefined) {
        const errorClass = (measured.error.class.split('\\').pop() as string).replace(/Exception$/, 'Error');
        output = { error: errorClass, message: comparable(errorClass, measured.error.message) };
    } else {
        const built = measured.output as IMeasuredSql;
        output = { sql: built.sql, params: bound(built.params) };
    }

    return output;
}

/**
 * The conditions against the PHP: every condition of `php-condition.json` was passed to `buildCondition()` of the
 * MySQL query builder of yiisoft/db (2.1.0, db-mysql 2.0.0, PHP 8.5) and gives the same SQL, the same parameters and
 * the same error here. The options of a `LIKE`, named keys of the condition in the PHP, are its fourth element.
 */
describe('conditions', () => {
    let measured: IMeasured;
    let queryBuilder: QueryBuilder;

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-condition.json');
    });

    beforeEach(() => {
        queryBuilder = new QueryBuilder(new Quoter());
        queryBuilder.setExpressionBuilders(new Map([[SubQuery, SubQueryBuilder]]));
    });

    it('gives what the PHP gives for every measured condition', () => {
        const gaps = measured.conditions
            .map((condition, index) => ({ index, condition: condition.condition, port: outcome(condition, queryBuilder), php: expected(condition) }))
            .filter((compared) => isDeepStrictEqual(compared.port, compared.php) === false);

        expect(measured.conditions.length).toBe(334);
        expect(gaps).toEqual([]);
    });

    it('builds the queries of the tests as the PHP builds its own', () => {
        for (const [name, built] of Object.entries(measured.queries)) {
            const params: IBoundParams = {};

            expect(queryBuilder.buildExpression(new SubQuery(name), params)).toBe(built.sql);
            expect(encode(params)).toEqual(bound(built.params));
        }
    });

    it('makes an Equals of a column, an AndX of several', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.createConditionFromArray({ a: 1 })).toBeInstanceOf(Equals);
        expect(queryBuilder.createConditionFromArray({ a: 1, b: 2 })).toBeInstanceOf(AndX);
        expect(queryBuilder.buildCondition({ a: 1 }, params)).toBe('`a` = 1');
        expect(queryBuilder.buildCondition({ a: 1, b: 'x' }, params)).toBe('(`a` = 1) AND (`b` = :qp0)');
        expect(params).toEqual({ ':qp0': new Param('x', DataType.STRING) });
    });

    it('makes an In of a column whose value is a list or a query', () => {
        expect(queryBuilder.createConditionFromArray({ a: [1, 2] })).toBeInstanceOf(In);
        expect(queryBuilder.createConditionFromArray({ a: new SubQuery('ids') })).toBeInstanceOf(In);
        expect(queryBuilder.buildCondition({ a: [1, 2] })).toBe('`a` IN (1, 2)');
        expect(queryBuilder.buildCondition({ a: new Set([1, 2]) })).toBe('`a` IN (1, 2)');
        expect(queryBuilder.buildCondition({ a: new SubQuery('ids') })).toBe('`a` IN (SELECT `id` FROM `user`)');
    });

    it('takes the class of an operator put in upper case, Simple when it has none', () => {
        expect(queryBuilder.createConditionFromArray(['like', 'a', 'x'])).toBeInstanceOf(Like);
        expect(queryBuilder.createConditionFromArray(['!=', 'a', 1])).toBeInstanceOf(NotEquals);
        expect(queryBuilder.createConditionFromArray(['regexp', 'a', '^x'])).toBeInstanceOf(Simple);
        expect(queryBuilder.buildCondition(['regexp', 'a', '^x'])).toBe('`a` REGEXP :qp0');
    });

    it('builds nothing of an empty condition, and 0 of the string 0', () => {
        expect(queryBuilder.buildCondition(null)).toBe('');
        expect(queryBuilder.buildCondition('')).toBe('');
        expect(queryBuilder.buildCondition([] as unknown as ICondition)).toBe('');
        expect(queryBuilder.buildCondition({})).toBe('');
        expect(queryBuilder.buildCondition('0')).toBe('0');
    });

    it('takes a string as an expression with the parameters bound so far', () => {
        const params: IBoundParams = { ':a': new Expression('LOWER(:n)', { ':n': 'x' }), ':b': 2 };

        expect(queryBuilder.buildCondition('a = :a AND b = :b', params)).toBe('a = LOWER(:n) AND b = :b');
        expect(params).toEqual({ ':b': 2, ':n': 'x' });
    });

    it('writes IS NULL and IS NOT NULL for a null value', () => {
        expect(queryBuilder.buildCondition({ a: null })).toBe('`a` IS NULL');
        expect(queryBuilder.buildCondition(['!=', 'a', null])).toBe('`a` IS NOT NULL');
        expect(queryBuilder.buildCondition(['>', 'a', null])).toBe('`a` > NULL');
    });

    it('writes an In of one value without spaces', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildCondition(['in', 'a', ['x']], params)).toBe('`a`=:qp0');
        expect(queryBuilder.buildCondition(['not in', 'a', ['y']], params)).toBe('`a`<>:qp1');
    });

    it('writes 0=1 for an empty In, nothing for an empty NotIn', () => {
        expect(queryBuilder.buildCondition(['in', 'a', []])).toBe('0=1');
        expect(queryBuilder.buildCondition({ a: {} })).toBe('0=1');
        expect(queryBuilder.buildCondition(['not in', 'a', []])).toBe('');
    });

    it('takes a null out of the values of an In and tests it apart', () => {
        expect(queryBuilder.buildCondition(['in', 'a', [1, 2, null]])).toBe('`a` IN (1, 2) OR `a` IS NULL');
        expect(queryBuilder.buildCondition(['not in', 'a', [1, null]])).toBe('`a`<>1 AND `a` IS NOT NULL');
        expect(queryBuilder.buildCondition(['in', 'a', [null]])).toBe('`a` IS NULL');
    });

    it('writes an In on several columns by row', () => {
        const rows = [{ a: 1, b: 2 }, { a: 3 }];

        expect(queryBuilder.buildCondition(['in', ['a', 'b'], rows])).toBe('(`a`, `b`) IN ((1, 2), (3, NULL))');
    });

    it('writes an In of a sub-query', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildCondition(['not in', 'a', new SubQuery('named')], params)).toBe('`a` NOT IN (SELECT `id` FROM `user` WHERE `status` = :qp0)');
        expect(queryBuilder.buildCondition(['in', ['a', 'b'], new SubQuery('ids')], params)).toBe('(`a`, `b`) IN (SELECT `id` FROM `user`)');
    });

    it('binds the value of a Like with its wildcards, escaped', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildCondition(['like', 'a', '50%_\\'], params)).toBe('`a` LIKE :qp0');
        expect(params[':qp0']).toEqual(new Param('%50\\%\\_\\\\%', DataType.STRING));
        expect(queryBuilder.buildCondition(['like', 'a', []])).toBe('0=1');
        expect(queryBuilder.buildCondition(['not like', 'a', []])).toBe('');
    });

    it('takes the options of a Like after its value', () => {
        const params: IBoundParams = {};
        const options = { escape: false, mode: LikeMode.CUSTOM, caseSensitive: true, conjunction: LikeConjunction.OR };

        expect(queryBuilder.buildCondition(['like', 'path', ['blog/%', 'news/%'], options], params)).toBe('BINARY `path` LIKE :qp0 OR BINARY `path` LIKE :qp1');
        expect(params[':qp0']).toEqual(new Param('blog/%', DataType.STRING));
        expect(() => queryBuilder.buildCondition(['like', 'a', 'x', { mode: 'nowhere' }])).toThrow('Operator "LIKE" requires "mode" to be an instance of LikeMode. Got string.');
    });

    it('joins the parts that build something, without parentheses around one alone', () => {
        expect(queryBuilder.buildCondition(['and', { a: 1 }, ['or', { b: 2 }, { c: 3 }]])).toBe('(`a` = 1) AND ((`b` = 2) OR (`c` = 3))');
        expect(queryBuilder.buildCondition(['and', ['not in', 'a', []], { b: 1 }])).toBe('`b` = 1');
        expect(queryBuilder.buildCondition(['or', {}, ''])).toBe('');
        expect(() => queryBuilder.buildCondition(['and', null, { a: 1 }])).toThrow(TypeError);
    });

    it('writes the opposite of a condition that has one, NOT (…) of any other', () => {
        expect(queryBuilder.buildCondition(['not', ['<', 'a', 1]])).toBe('`a` >= 1');
        expect(queryBuilder.buildCondition(['not', { a: [1, 2] }])).toBe('`a` NOT IN (1, 2)');
        expect(queryBuilder.buildCondition(['not', ['like', 'a', 'x']])).toBe('`a` NOT LIKE :qp0');
        expect(queryBuilder.buildCondition(['not', ['not', { a: 1 }]])).toBe('`a` = 1');
        expect(queryBuilder.buildCondition(['not', { a: 1, b: 2 }])).toBe('NOT ((`a` = 1) AND (`b` = 2))');
        expect(queryBuilder.buildCondition(new Not('a = 1'))).toBe('NOT (a = 1)');
    });

    it('binds both bounds of a Between, a number too', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildCondition(['between', 'a', 1, 10], params)).toBe('`a` BETWEEN :qp0 AND :qp1');
        expect(params).toEqual({ ':qp0': 1, ':qp1': 10 });
    });

    it('writes an Exists of a sub-query, and refuses what is not one', () => {
        expect(queryBuilder.buildCondition(['not exists', new SubQuery('ids')])).toBe('NOT EXISTS (SELECT `id` FROM `user`)');
        expect(() => queryBuilder.buildCondition(['exists', new Expression('NOW()')])).toThrow(InvalidArgumentError);
        expect(() => queryBuilder.buildCondition(['exists', 'x'])).toThrow('Sub-query for EXISTS operator must be a Query object.');
    });

    it('writes a JSON_OVERLAPS, and has no builder for an array column', () => {
        const params: IBoundParams = {};

        expect(queryBuilder.buildCondition(['json overlaps', 'a', [1, 2]], params)).toBe('JSON_OVERLAPS(`a`, :qp0)');
        expect(params[':qp0']).toEqual(new Param('[1,2]', DataType.STRING));
        expect(() => queryBuilder.buildCondition(['array overlaps', 'a', [1, 2]])).toThrow(NotSupportedError);
        expect(() => queryBuilder.buildCondition(['array overlaps', 'a', [1, 2]])).toThrow('Expression of class ArrayOverlaps can not be built in QueryBuilder');
    });

    it('keeps the form of the conditions the Elastic queries of the PHP nest', () => {
        const params: IBoundParams = {};
        const where = ['or', ['and', { title: 'Product A' }, { category: 'electronics' }], { category: 'books' }];

        expect(queryBuilder.buildCondition(where as ICondition, params)).toBe('((`title` = :qp0) AND (`category` = :qp1)) OR (`category` = :qp2)');
        expect(queryBuilder.buildCondition({ '{{%testModels}}.[[title]]': 'x' }, {})).toBe('{{%testModels}}.[[title]] = :qp0');
    });

    it('creates the condition of an operator registered by the application', () => {
        queryBuilder.setConditionClasses(new Map([['SAME', Equals]]));

        expect(queryBuilder.createConditionFromArray(['same', 'a', 1])).toBeInstanceOf(Equals);
        expect(queryBuilder.buildCondition(['same', 'a', 1])).toBe('`a` = 1');
    });
});
