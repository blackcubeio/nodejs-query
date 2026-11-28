/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpTruthy, phpInteger, phpNumber } from '@blackcube/php-js-toolkit';
import { isBound } from './bound-params';
import { Between, NotBetween } from './conditions/between';
import { BetweenBuilder } from './conditions/builders/between-builder';
import { CompareBuilder } from './conditions/builders/compare-builder';
import { ExistsBuilder } from './conditions/builders/exists-builder';
import { InBuilder } from './conditions/builders/in-builder';
import { JsonOverlapsBuilder } from './conditions/builders/json-overlaps-builder';
import { LikeBuilder } from './conditions/builders/like-builder';
import { LogicalBuilder } from './conditions/builders/logical-builder';
import { NotBuilder } from './conditions/builders/not-builder';
import { SimpleBuilder } from './conditions/builders/simple-builder';
import {
    Equals,
    GreaterThan,
    GreaterThanOrEqual,
    LessThan,
    LessThanOrEqual,
    NotEquals,
} from './conditions/compare';
import { Exists, NotExists } from './conditions/exists';
import { In, NotIn } from './conditions/in';
import { Like, NotLike } from './conditions/like';
import { AndX, OrX } from './conditions/logical';
import { Not } from './conditions/not';
import { ArrayOverlaps, JsonOverlaps } from './conditions/overlaps';
import { Simple } from './conditions/simple';
import { ArrayValue, Expression, JsonValue, Param } from './expression';
import { ArrayValueBuilder, ExpressionBuilder, JsonValueBuilder, ParamBuilder } from './expression-builder';
import { isExpression } from './is-expression';
import { isQuery } from './is-query';
import { isIterable, isPlainObject } from './iterable';
import { DataType } from './query.enums';
import { InvalidArgumentError, NotSupportedError } from './query.errors';
import type {
    IBoundParams,
    ICondition,
    IConditionConstructor,
    IExpression,
    IExpressionBuilder,
    IExpressionBuilderConstructor,
    IExpressionConstructor,
} from './query.interfaces';
import type { Quoter } from './quoter';
import { SqlParser } from './sql-parser';

const TRUE_VALUE = 'TRUE';

const FALSE_VALUE = 'FALSE';

const NULL_VALUE = 'NULL';

/**
 * Builds the SQL of MySQL and MariaDB — the port of `Yiisoft\Db\QueryBuilder\AbstractQueryBuilder`, of
 * `AbstractDQLQueryBuilder` and of their MySQL classes.
 *
 * A value goes into a SQL the way the PHP puts it: a string is bound under `:qp0`, `:qp1`…; an integer, a float, a
 * boolean and `null` are written in the SQL; an expression is built by the builder registered for its class. A
 * condition is given in the format of Yii — a hash, an operator, a SQL string, an expression — and becomes an
 * expression of the class registered for its operator.
 */
export class QueryBuilder {
    /**
     * The prefix of the placeholders the builder names itself.
     */
    static readonly PARAM_PREFIX = ':qp';

    private readonly quoter: Quoter;

    private conditionClasses: Map<string, IConditionConstructor>;

    private expressionBuilders: Map<IExpressionConstructor, IExpressionBuilderConstructor>;

    constructor(quoter: Quoter) {
        this.quoter = quoter;
        this.conditionClasses = this.defaultConditionClasses();
        this.expressionBuilders = this.defaultExpressionBuilders();
    }

    /**
     * Bind a value under the next free name: `:qp<number of parameters bound>`, then `:qp<n>_0`, `:qp<n>_1`… when the
     * name is taken.
     *
     * @returns the name
     */
    bindParam(value: unknown, params: IBoundParams = {}): string {
        const count = Object.keys(params).length;
        let name = `${QueryBuilder.PARAM_PREFIX}${count}`;
        let additionalCount = 0;

        while (isBound(params, name) === true) {
            name = `${QueryBuilder.PARAM_PREFIX}${count}_${additionalCount}`;
            additionalCount += 1;
        }

        params[name] = value;

        return name;
    }

    /**
     * The SQL of a condition, its parameters added to the bound ones. Nothing — `null`, an empty string, an empty
     * list or object — gives an empty SQL. A SQL string takes the parameters bound so far as its own: one of them
     * that is an expression is built in the place of its placeholder.
     *
     *     buildCondition({ active: true, title: 'x' }, params)     // (`active` = TRUE) AND (`title` = :qp0)
     *     buildCondition(['or', ['>', 'level', 2], { id: [1, 2] }], params)
     */
    buildCondition(condition: ICondition | null | undefined, params: IBoundParams = {}): string {
        let sql: string;

        if (this.isEmptyCondition(condition) === true) {
            sql = condition === '0' ? '0' : '';
        } else {
            let expression: IExpression;

            if (Array.isArray(condition) === true || isPlainObject(condition) === true) {
                expression = this.createConditionFromArray(condition as unknown[] | Record<string, unknown>);
            } else if (typeof condition === 'string') {
                const names = Object.keys(params);
                const isList = names.every((name, index) => name === String(index));

                expression = new Expression(condition, isList === true ? names.map((name) => params[name]) : { ...params });
                for (const name of names) {
                    delete params[name];
                }
            } else {
                expression = condition as IExpression;
            }

            sql = this.buildExpression(expression, params);
        }

        return sql;
    }

    /**
     * The SQL of an expression, its parameters added to the bound ones.
     */
    buildExpression(expression: IExpression, params: IBoundParams = {}): string {
        return this.getExpressionBuilder(expression).build(expression, params);
    }

    /**
     * What stands for a value in a SQL: the value itself for a number, a boolean and `null`; a placeholder for a
     * string, bound as a `Param`; the SQL of an expression. A list becomes a JSON array, a plain object a JSON
     * object, bytes a large object.
     */
    buildValue(value: unknown, params: IBoundParams): string {
        let sql: string;

        if (value === null || value === undefined) {
            sql = NULL_VALUE;
        } else if (typeof value === 'boolean') {
            sql = value === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (typeof value === 'number') {
            sql = phpNumber(value);
        } else if (typeof value === 'bigint') {
            sql = value.toString();
        } else if (typeof value === 'string') {
            sql = this.bindParam(new Param(value, DataType.STRING), params);
        } else if (Array.isArray(value) === true) {
            sql = this.buildExpression(new ArrayValue(value as unknown[]), params);
        } else if (value instanceof Param) {
            sql = this.bindParam(value, params);
        } else if (isExpression(value) === true) {
            sql = this.buildExpression(value as IExpression, params);
        } else if (value instanceof Uint8Array) {
            sql = this.bindParam(new Param(value, DataType.LOB), params);
        } else if (this.isPlainObject(value) === true) {
            sql = this.buildExpression(new JsonValue(value), params);
        } else {
            sql = this.bindParam(value, params);
        }

        return sql;
    }

    /**
     * The expression of a condition in hash or operator format.
     *
     * In operator format the operator, put in upper case, gives the class registered for it, `Simple` when none is.
     * In hash format every column makes an `Equals`, an `In` when its value is a list, a plain object or a query;
     * several columns are joined by an `AndX`.
     *
     * @throws InvalidArgumentError when a list does not start with an operator, or when the operands do not suit it
     */
    createConditionFromArray(condition: unknown[] | Record<string, unknown>): IExpression {
        let created: IExpression;

        if (Array.isArray(condition) === true && condition[0] !== null && condition[0] !== undefined) {
            const [first, ...operands] = condition as unknown[];
            const operator = String(first).replace(/[a-z]+/g, (letters) => letters.toUpperCase());
            const conditionClass = this.conditionClasses.get(operator) ?? Simple;

            created = conditionClass.fromArrayDefinition(operator, operands);
        } else {
            if (Array.isArray(condition) === true && (condition as unknown[]).length > 0) {
                throw new InvalidArgumentError('Condition array must have string keys.');
            }

            const conditions = Object.entries(condition).map(([column, value]) => (isIterable(value) === true || isQuery(value) === true
                ? new In(column, value)
                : new Equals(column, value)));

            created = conditions.length === 1 ? conditions[0] : new AndX(...conditions);
        }

        return created;
    }

    /**
     * The builder registered for the class of an expression.
     */
    getExpressionBuilder(expression: IExpression): IExpressionBuilder {
        const expressionClass = expression.constructor as IExpressionConstructor;
        const builderClass = this.expressionBuilders.get(expressionClass);

        if (builderClass === undefined) {
            throw new NotSupportedError(`Expression of class ${expressionClass.name} can not be built in ${this.constructor.name}`);
        }

        return new builderClass(this);
    }

    getQuoter(): Quoter {
        return this.quoter;
    }

    /**
     * A bound parameter written as a SQL literal, by its type.
     */
    prepareParam(param: Param): string {
        let sql: string;

        if (param.type === DataType.BOOLEAN) {
            sql = isPhpTruthy(param.value) === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (param.type === DataType.INTEGER) {
            sql = phpInteger(param.value);
        } else if (param.type === DataType.LOB) {
            sql = this.prepareBinary(param.value);
        } else if (param.type === DataType.NULL) {
            sql = NULL_VALUE;
        } else {
            sql = this.prepareValue(param.value);
        }

        return sql;
    }

    /**
     * A value written as a SQL literal, nothing bound: what a raw SQL carries in the place of its placeholders.
     */
    prepareValue(value: unknown): string {
        let sql: string;

        if (value === null || value === undefined) {
            sql = NULL_VALUE;
        } else if (typeof value === 'boolean') {
            sql = value === true ? TRUE_VALUE : FALSE_VALUE;
        } else if (typeof value === 'number') {
            sql = phpNumber(value);
        } else if (typeof value === 'bigint') {
            sql = value.toString();
        } else if (typeof value === 'string') {
            sql = this.quoter.quoteValue(value);
        } else if (Array.isArray(value) === true) {
            sql = this.prepareExpression(new ArrayValue(value as unknown[]));
        } else if (value instanceof Param) {
            sql = this.prepareParam(value);
        } else if (isExpression(value) === true) {
            sql = this.prepareExpression(value as IExpression);
        } else if (value instanceof Uint8Array) {
            sql = this.prepareBinary(value);
        } else if (this.isPlainObject(value) === true) {
            sql = this.prepareExpression(new JsonValue(value));
        } else {
            sql = this.quoter.quoteValue(String(value));
        }

        return sql;
    }

    /**
     * A SQL with placeholders replaced: each one once, at its first occurrence out of the quoted strings and the
     * comments. A list of replacements replaces nothing.
     *
     * @param replacements by placeholder, with or without its colon
     */
    replacePlaceholders(sql: string, replacements: Record<string, string> | string[]): string {
        let replaced = sql;
        const named = replacements as Record<string, string>;

        if (isBound(named, '0') === false) {
            const pending = new Map<string, string>();
            const names = Object.keys(named);

            for (const name of names.filter((placeholder) => placeholder.charAt(0) === ':')) {
                pending.set(name, named[name]);
            }
            for (const name of names.filter((placeholder) => placeholder.charAt(0) !== ':')) {
                pending.set(`:${name}`, named[name]);
            }

            const parser = this.createSqlParser(sql);
            let offset = 0;
            let found = parser.getNextPlaceholder();

            while (found !== null) {
                const replacement = pending.get(found.placeholder);

                if (replacement !== undefined) {
                    const start = found.position + offset;

                    replaced = `${replaced.slice(0, start)}${replacement}${replaced.slice(start + found.placeholder.length)}`;
                    offset += replacement.length - found.placeholder.length;
                    pending.delete(found.placeholder);
                }

                found = pending.size === 0 ? null : parser.getNextPlaceholder();
            }
        }

        return replaced;
    }

    /**
     * Register classes of conditions for operators, over the ones already known: an operator of the application, or
     * another class for a known one.
     *
     * @param classes by operator, in upper case
     */
    setConditionClasses(classes: Map<string, IConditionConstructor>): void {
        for (const [operator, conditionClass] of classes) {
            this.conditionClasses.set(operator, conditionClass);
        }
    }

    /**
     * Register builders for classes of expressions, over the ones already known: a class of queries to embed as a
     * sub-query, a class of the application.
     */
    setExpressionBuilders(builders: Map<IExpressionConstructor, IExpressionBuilderConstructor>): void {
        for (const [expressionClass, builderClass] of builders) {
            this.expressionBuilders.set(expressionClass, builderClass);
        }
    }

    protected createSqlParser(sql: string): SqlParser {
        return new SqlParser(sql);
    }

    /**
     * The class of conditions of every operator of the operator format.
     */
    protected defaultConditionClasses(): Map<string, IConditionConstructor> {
        return new Map<string, IConditionConstructor>([
            ['NOT', Not],
            ['AND', AndX],
            ['OR', OrX],
            ['=', Equals],
            ['!=', NotEquals],
            ['<>', NotEquals],
            ['>', GreaterThan],
            ['>=', GreaterThanOrEqual],
            ['<', LessThan],
            ['<=', LessThanOrEqual],
            ['BETWEEN', Between],
            ['NOT BETWEEN', NotBetween],
            ['IN', In],
            ['NOT IN', NotIn],
            ['LIKE', Like],
            ['NOT LIKE', NotLike],
            ['EXISTS', Exists],
            ['NOT EXISTS', NotExists],
            ['ARRAY OVERLAPS', ArrayOverlaps],
            ['JSON OVERLAPS', JsonOverlaps],
        ]);
    }

    protected defaultExpressionBuilders(): Map<IExpressionConstructor, IExpressionBuilderConstructor> {
        return new Map<IExpressionConstructor, IExpressionBuilderConstructor>([
            [Expression, ExpressionBuilder],
            [Param, ParamBuilder],
            [ArrayValue, ArrayValueBuilder],
            [JsonValue, JsonValueBuilder],
            [Not, NotBuilder],
            [AndX, LogicalBuilder],
            [OrX, LogicalBuilder],
            [Between, BetweenBuilder],
            [NotBetween, BetweenBuilder],
            [In, InBuilder],
            [NotIn, InBuilder],
            [Like, LikeBuilder],
            [NotLike, LikeBuilder],
            [Equals, CompareBuilder],
            [NotEquals, CompareBuilder],
            [GreaterThan, CompareBuilder],
            [GreaterThanOrEqual, CompareBuilder],
            [LessThan, CompareBuilder],
            [LessThanOrEqual, CompareBuilder],
            [Exists, ExistsBuilder],
            [NotExists, ExistsBuilder],
            [Simple, SimpleBuilder],
            [JsonOverlaps, JsonOverlapsBuilder],
        ]);
    }

    /**
     * Whether a condition is nothing: `null`, an empty string, `'0'`, an empty list or an empty plain object — the
     * `empty()` of the PHP.
     */
    protected isEmptyCondition(condition: unknown): boolean {
        return condition === null
            || condition === undefined
            || condition === ''
            || condition === '0'
            || (Array.isArray(condition) === true && (condition as unknown[]).length === 0)
            || (isPlainObject(condition) === true && Object.keys(condition as Record<string, unknown>).length === 0);
    }

    /**
     * Whether a value is an object written with braces: the associative array of the PHP.
     */
    protected isPlainObject(value: unknown): boolean {
        return isPlainObject(value);
    }

    /**
     * Bytes written as a hexadecimal literal.
     */
    protected prepareBinary(value: unknown): string {
        let binary: Uint8Array;

        if (value instanceof Uint8Array) {
            binary = value;
        } else if (typeof value === 'number') {
            binary = Buffer.from(phpNumber(value));
        } else {
            binary = Buffer.from(String(value));
        }

        return `0x${Buffer.from(binary).toString('hex')}`;
    }

    /**
     * An expression written with its parameters as literals in the place of their placeholders.
     */
    protected prepareExpression(expression: IExpression): string {
        const params: IBoundParams = {};
        const sql = this.buildExpression(expression, params);
        const replacements: Record<string, string> = {};

        for (const [name, value] of Object.entries(params)) {
            replacements[name] = this.prepareValue(value);
        }

        return this.replacePlaceholders(sql, replacements);
    }
}
