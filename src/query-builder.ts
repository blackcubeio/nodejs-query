/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpTruthy, phpInteger, phpNumber } from '@blackcube/php-js-toolkit';
import { isBound } from './bound-params';
import { ArrayValue, Expression, JsonValue, Param } from './expression';
import { ArrayValueBuilder, ExpressionBuilder, JsonValueBuilder, ParamBuilder } from './expression-builder';
import { isExpression } from './is-expression';
import { DataType } from './query.enums';
import { NotSupportedError } from './query.errors';
import type {
    IBoundParams,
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
 * Builds the SQL of MySQL and MariaDB — the port of `Yiisoft\Db\QueryBuilder\AbstractQueryBuilder` and of
 * `Yiisoft\Db\Mysql\QueryBuilder`.
 *
 * A value goes into a SQL the way the PHP puts it: a string is bound under `:qp0`, `:qp1`…; an integer, a float, a
 * boolean and `null` are written in the SQL; an expression is built by the builder registered for its class.
 */
export class QueryBuilder {
    /**
     * The prefix of the placeholders the builder names itself.
     */
    static readonly PARAM_PREFIX = ':qp';

    private readonly quoter: Quoter;

    private expressionBuilders: Map<IExpressionConstructor, IExpressionBuilderConstructor>;

    constructor(quoter: Quoter) {
        this.quoter = quoter;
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

    protected defaultExpressionBuilders(): Map<IExpressionConstructor, IExpressionBuilderConstructor> {
        return new Map<IExpressionConstructor, IExpressionBuilderConstructor>([
            [Expression, ExpressionBuilder],
            [Param, ParamBuilder],
            [ArrayValue, ArrayValueBuilder],
            [JsonValue, JsonValueBuilder],
        ]);
    }

    /**
     * Whether a value is an object written with braces: the associative array of the PHP.
     */
    protected isPlainObject(value: unknown): boolean {
        const prototype = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined;

        return prototype === Object.prototype || prototype === null;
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
