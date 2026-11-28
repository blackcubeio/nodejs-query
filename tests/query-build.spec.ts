/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isDeepStrictEqual } from 'node:util';
import { Expression, Param } from '../src/expression';
import { Query } from '../src/query';
import { QueryBuilder } from '../src/query-builder';
import { DataType, SortDirection } from '../src/query.enums';
import { LogicError } from '../src/query.errors';
import type { IBoundParams } from '../src/query.interfaces';
import { Quoter } from '../src/quoter';
import { fixture } from './support/fixture-helper';

type ICall = [method: string, ...args: unknown[]];

interface IMeasuredQuery {
    calls: ICall[];
    params?: unknown;
    output?: { sql: string; params: unknown };
    error?: { class: string; message: string };
}

interface IMeasured {
    exists: string;
    queries: IMeasuredQuery[];
}

type Mark = Record<string, unknown>;

/**
 * A query on which the calls of a case are made, as the PHP made them on its own.
 */
function madeQuery(calls: ICall[]): Query {
    const query = new Query();

    for (const [method, ...args] of calls) {
        (query as unknown as Record<string, (...given: unknown[]) => unknown>)[method](...args.map(decode));
    }

    return query;
}

/**
 * A value of the fixture, its marks turned into what they stand for: `{ $param: [value, type] }` a `Param`,
 * `{ $expression: [sql, params] }` an `Expression`, `{ $query: [calls] }` a query.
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
        } else if (Array.isArray(mark.$query) === true) {
            decoded = madeQuery(mark.$query as ICall[]);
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
 * What the port gives for a measured query, in the shape of the fixture.
 */
function outcome(measured: IMeasuredQuery, queryBuilder: QueryBuilder): unknown {
    let output: unknown;

    try {
        const [sql, params] = queryBuilder.build(madeQuery(measured.calls), bound(decode(measured.params ?? {})));
        output = { sql, params: encode(params) };
    } catch (error: unknown) {
        output = { error: (error as Error).constructor.name, message: (error as Error).message };
    }

    return output;
}

/**
 * What the PHP gave for a measured query: its bound parameters by name, the class of its error under the name the
 * port gives it.
 */
function expected(measured: IMeasuredQuery): unknown {
    let output: unknown;

    if (measured.error !== undefined) {
        const errorClass = (measured.error.class.split('\\').pop() as string).replace(/Exception$/, 'Error');
        output = { error: errorClass, message: measured.error.message };
    } else {
        const built = measured.output as { sql: string; params: unknown };
        output = { sql: built.sql, params: bound(built.params) };
    }

    return output;
}

/**
 * The queries against the PHP: for every case of `php-query.json` the same calls were made on a `Query` of
 * yiisoft/db (2.1.0, db-mysql 2.0.0, PHP 8.5), built by its MySQL query builder, and give the same SQL and the same
 * parameters here. Where the PHP keys an array by alias, the calls give a plain object; a direction is `ASC` or
 * `DESC` where the PHP has `SORT_ASC` and `SORT_DESC`.
 */
describe('the SQL of a query', () => {
    let measured: IMeasured;
    let queryBuilder: QueryBuilder;

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-query.json');
    });

    beforeEach(() => {
        queryBuilder = new QueryBuilder(new Quoter());
    });

    it('gives what the PHP gives for every measured query', () => {
        const gaps = measured.queries
            .map((query, index) => ({ index, calls: query.calls, port: outcome(query, queryBuilder), php: expected(query) }))
            .filter((compared) => isDeepStrictEqual(compared.port, compared.php) === false);

        expect(measured.queries.length).toBe(218);
        expect(gaps).toEqual([]);
    });

    it('writes the clauses in their order, the empty ones left out', () => {
        const query = new Query()
            .limit(10)
            .orderBy('a')
            .having('COUNT(*) > 1')
            .groupBy('a')
            .andWhere({ b: 1 })
            .innerJoin('post p', 'p.id = u.id')
            .from('user u')
            .select('a');

        expect(queryBuilder.build(query)[0]).toBe('SELECT `a` FROM `user` `u` INNER JOIN `post` `p` ON p.id = u.id WHERE `b` = 1 GROUP BY `a` HAVING COUNT(*) > 1 ORDER BY `a` LIMIT 10');
        expect(queryBuilder.build(new Query())[0]).toBe('SELECT *');
    });

    it('selects everything without a column, and quotes a column with its alias', () => {
        expect(queryBuilder.build(new Query().from('user'))[0]).toBe('SELECT * FROM `user`');
        expect(queryBuilder.build(new Query().select('id AS i, u.name n'))[0]).toBe('SELECT `id` AS `i`, `u`.`name` AS `n`');
        expect(queryBuilder.build(new Query().select(['id', { total: 'COUNT(*)' }]))[0]).toBe('SELECT `id`, COUNT(*) AS `total`');
        expect(queryBuilder.build(new Query().select('COUNT(*)'))[0]).toBe('SELECT COUNT(*)');
    });

    it('holds a column selected twice once, and adds columns to the selected ones', () => {
        const query = new Query().select('id, id').addSelect('name').addSelect({ id: 'u.id' });

        expect([...query.getSelect().keys()]).toEqual(['id', 'name']);
        expect(queryBuilder.build(query)[0]).toBe('SELECT `u`.`id` AS `id`, `name`');
    });

    it('writes a table with its alias, a sub-query between parentheses', () => {
        const subQuery = new Query().select('id').from('user').where({ status: 'x' });

        expect(queryBuilder.build(new Query().from('user u'))[0]).toBe('SELECT * FROM `user` `u`');
        expect(queryBuilder.build(new Query().from('user AS u, post'))[0]).toBe('SELECT * FROM `user` `u`, `post`');
        expect(queryBuilder.build(new Query().from({ u: '{{%user}}' }))[0]).toBe('SELECT * FROM {{%user}} `u`');
        expect(queryBuilder.build(new Query().from({ s: subQuery }))).toEqual([
            'SELECT * FROM (SELECT `id` FROM `user` WHERE `status` = :qp0) `s`',
            { ':qp0': new Param('x', DataType.STRING) },
        ]);
    });

    it('takes the string values of the hash condition of a join as column names', () => {
        const query = new Query().from('user u').innerJoin({ p: 'post' }, { 'p.userId': 'u.id', 'p.active': true });

        expect(queryBuilder.build(query)).toEqual([
            'SELECT * FROM `user` `u` INNER JOIN `post` `p` ON (`p`.`userId` = `u`.`id`) AND (`p`.`active` = TRUE)',
            {},
        ]);
        expect(queryBuilder.build(new Query().from('user').leftJoin('post'))[0]).toBe('SELECT * FROM `user` LEFT JOIN `post`');
    });

    it('sets a condition alone on a query without one, and joins the next ones with and', () => {
        const query = new Query().andWhere({ a: 1 });

        expect(query.getWhere()).toEqual({ a: 1 });
        query.andWhere({ b: 2 });
        expect(query.getWhere()).toEqual(['and', { a: 1 }, { b: 2 }]);
        query.andWhere({ c: 3 });
        expect(query.getWhere()).toEqual(['and', { a: 1 }, { b: 2 }, { c: 3 }]);
        query.orWhere({ d: 4 });
        expect(query.getWhere()).toEqual(['or', ['and', { a: 1 }, { b: 2 }, { c: 3 }], { d: 4 }]);
        expect(queryBuilder.build(query)[0]).toBe('SELECT * WHERE ((`a` = 1) AND (`b` = 2) AND (`c` = 3)) OR (`d` = 4)');
    });

    it('leaves the condition its caller wrote as it is', () => {
        const written = ['and', { a: 1 }, { b: 2 }];
        const query = new Query().where(written as never).andWhere({ c: 3 });

        expect(written).toEqual(['and', { a: 1 }, { b: 2 }]);
        expect(query.getWhere()).toEqual(['and', { a: 1 }, { b: 2 }, { c: 3 }]);
    });

    it('refuses a second where and a second having', () => {
        expect(() => new Query().where({ a: 1 }).where({ b: 2 })).toThrow(LogicError);
        expect(() => new Query().having({ a: 1 }).having({ b: 2 })).toThrow('The `having` condition was set earlier. Use the `setHaving()`, `andHaving()` or `orHaving()` method.');
        expect(new Query().where({ a: 1 }).setWhere({ b: 2 }).getWhere()).toEqual({ b: 2 });
    });

    it('writes DESC and leaves ASC out', () => {
        expect(queryBuilder.build(new Query().orderBy('a ASC, b DESC'))[0]).toBe('SELECT * ORDER BY `a`, `b` DESC');
        expect(queryBuilder.build(new Query().orderBy({ a: SortDirection.DESC }).addOrderBy('b'))[0]).toBe('SELECT * ORDER BY `a` DESC, `b`');
        expect(queryBuilder.build(new Query().orderBy(new Expression('RAND()')))[0]).toBe('SELECT * ORDER BY RAND()');
        expect(() => queryBuilder.build(new Query().orderBy(['a']))).toThrow(TypeError);
    });

    it('writes the limit of MySQL, and a limit for an offset alone', () => {
        expect(queryBuilder.build(new Query().limit(10).offset(5))[0]).toBe('SELECT * LIMIT 10 OFFSET 5');
        expect(queryBuilder.build(new Query().offset(5))[0]).toBe('SELECT * LIMIT 5, 18446744073709551615');
        expect(queryBuilder.build(new Query().limit(0))[0]).toBe('SELECT * LIMIT 0');
        expect(queryBuilder.build(new Query().limit(-1))[0]).toBe('SELECT *');
        expect(queryBuilder.build(new Query().limit(1.5))[0]).toBe('SELECT *');
        expect(queryBuilder.build(new Query().limit(new Expression('1 + 1')))[0]).toBe('SELECT *');
    });

    it('writes a union after the query between parentheses', () => {
        const other = new Query().from('post').where({ status: 'y' });
        const query = new Query().from('user').where({ status: 'x' }).union(other).union('SELECT 1', true);

        expect(queryBuilder.build(query)).toEqual([
            '(SELECT * FROM `user` WHERE `status` = :qp0) UNION ( SELECT * FROM `post` WHERE `status` = :qp1 ) UNION ALL ( SELECT 1 )',
            { ':qp0': new Param('x', DataType.STRING), ':qp1': new Param('y', DataType.STRING) },
        ]);
    });

    it('puts the parameters given first, the ones of the query after, and leaves the given ones as they are', () => {
        const given: IBoundParams = { ':a': 2, ':b': 3 };
        const query = new Query().where('a = :a', { ':a': 1 });

        expect(queryBuilder.build(query, given)).toEqual(['SELECT * WHERE a = :a', { ':a': 1, ':b': 3 }]);
        expect(given).toEqual({ ':a': 2, ':b': 3 });
        expect(new Query().params({ ':a': 1 }).addParams({ ':b': 2 }).addParams([3]).getParams()).toEqual({ ':a': 1, ':b': 2, 0: 3 });
    });

    it('builds a query as a sub-query where a column or a condition takes one', () => {
        const subQuery = new Query().select('id').from('user').where({ status: 'x' });
        const query = new Query().select({ first: subQuery }).from('post').where(['exists', subQuery]).andWhere({ title: 'y' });

        expect(queryBuilder.build(query)[0]).toBe('SELECT (SELECT `id` FROM `user` WHERE `status` = :qp0) AS `first` FROM `post` WHERE (EXISTS (SELECT `id` FROM `user` WHERE `status` = :qp1)) AND (`title` = :qp2)');
    });

    it('tells whether a SQL gives a row', () => {
        expect(queryBuilder.selectExists('SELECT 1')).toBe(measured.exists);
    });

    it('keeps the flag of a query that reads nothing', () => {
        expect(new Query().shouldEmulateExecution()).toBe(false);
        expect(new Query().emulateExecution().shouldEmulateExecution()).toBe(true);
        expect(new Query().emulateExecution().emulateExecution(false).shouldEmulateExecution()).toBe(false);
    });
});
