/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpInteger } from '@blackcube/nodejs-php-compat';
import type { Connection } from './connection';
import { DataReader } from './data-reader';
import type { IBatchRow, IColumnValues } from './dml-query-builder';
import { Param } from './expression';
import { isQuery } from './is-query';
import type { Query } from './query';
import type { QueryBuilder } from './query-builder';
import { DataType } from './query.enums';
import { NotSupportedError, QueryError } from './query.errors';
import type { IBoundParams, ICondition, IParams, IStatementResult } from './query.interfaces';
import { SqlParser } from './sql-parser';

/**
 * A SQL statement and its parameters, run on a connection — the port of `Yiisoft\Db\Command\AbstractCommand` and of
 * the MySQL command.
 *
 *     const command = connection.createCommand('SELECT * FROM {{%contents}} WHERE [[id]] = :id', { ':id': 12 });
 *     const row = await command.queryOne();
 *     command.getRawSql();     // SELECT * FROM `contents` WHERE `id` = 12
 *
 * The SQL is written with `:name` placeholders; a value is bound with the type of what it is — a boolean, an
 * integer, `null`, bytes, a string for anything else.
 *
 * The methods that write a row (`insert`, `update`, `upsert`…) convert each value by the column it goes to: they read
 * the schema of the table, hence their promise.
 *
 *     const command = await connection.createCommand().insert('{{%contents}}', { name: 'Home', active: true });
 *     await command.execute();
 */
export class Command {
    protected params: Record<string, Param> = {};

    private sql = '';

    constructor(protected readonly db: Connection) {
    }

    /**
     * Bind a value under a name, with a type or the one of what it is.
     */
    bindValue(name: string | number, value: unknown, dataType: DataType | null = null): this {
        this.params[String(name)] = new Param(value, dataType ?? this.getDataType(value));

        return this;
    }

    /**
     * Bind values by name. A `Param` is bound with its own type.
     */
    bindValues(values: IParams): this {
        for (const [name, value] of Object.entries(values)) {
            this.params[name] = value instanceof Param ? value : new Param(value, this.getDataType(value));
        }

        return this;
    }

    /**
     * Set the command to delete the rows of a table a condition gives, all of them without a condition.
     */
    delete(table: string, condition: ICondition = '', params: IParams = {}): this {
        const bound: IBoundParams = { ...params };
        const sql = this.getQueryBuilder().delete(table, condition, bound);

        return this.setSql(sql).bindValues(bound);
    }

    /**
     * Run the statement.
     *
     * @returns the rows it has changed, inserted or deleted; the rows it gives for a `SELECT`; `0` without a SQL
     * @throws QueryError when the server refuses it
     */
    async execute(): Promise<number> {
        let count = 0;

        if (this.sql !== '') {
            count = (await this.queryInternal()).affectedRows;
        }

        return count;
    }

    /**
     * The bound parameters by name: their values, or the `Param` they are bound as.
     */
    getParams(asValues = true): Record<string, unknown> {
        let params: Record<string, unknown> = this.params;

        if (asValues === true) {
            params = Object.fromEntries(Object.entries(this.params).map(([name, param]) => [name, param.value]));
        }

        return params;
    }

    /**
     * The SQL with every parameter written in the place of its placeholder: what the server is asked, in one
     * string. It is the same from one call to the next for the same SQL and the same parameters.
     */
    getRawSql(): string {
        const names = Object.keys(this.params);
        let rawSql = this.sql;

        if (names.length > 0) {
            const queryBuilder = this.getQueryBuilder();
            const literals = Object.fromEntries(names.map((name) => [name, queryBuilder.prepareParam(this.params[name])]));

            if (literals['0'] === undefined) {
                rawSql = queryBuilder.replacePlaceholders(this.sql, literals);
            } else {
                rawSql = this.sql.split('?').map((part, index) => `${part}${literals[String(index)] ?? ''}`).join('');
            }
        }

        return rawSql;
    }

    getSql(): string {
        return this.sql;
    }

    /**
     * Set the command to insert a row, or the rows a query gives (`INSERT INTO … SELECT`).
     *
     * @param columns the values by column name, or a query that names what it selects
     */
    async insert(table: string, columns: IColumnValues | Query): Promise<this> {
        const params: IBoundParams = {};
        const sql = await this.getQueryBuilder().insert(table, columns, params);

        return this.setSql(sql).bindValues(params);
    }

    /**
     * Set the command to insert several rows at once.
     *
     * @param rows the rows: lists of values in the order of the columns, or values by column name
     * @param columns the column names; the names of the first row when absent
     */
    async insertBatch(table: string, rows: Iterable<IBatchRow>, columns: string[] = []): Promise<this> {
        const params: IBoundParams = {};
        const rawTable = this.getQueryBuilder().getQuoter().getRawTableName(table);
        const sql = await this.getQueryBuilder().insertBatch(rawTable, rows, columns, params);

        return this.setRawSql(sql).bindValues(params);
    }

    /**
     * Insert a row and give the values of its primary key: the identifier the server has generated, or the inserted
     * values — the default ones for the columns that were not given. They come as the server and the caller give
     * them; the columns of the schema convert them.
     *
     * @returns the values by column name, empty for a table without a primary key
     * @throws NotSupportedError for a query inserted in a table whose primary key the server does not generate
     */
    async insertReturningPks(table: string, columns: IColumnValues | Query): Promise<Record<string, unknown>> {
        const tableSchema = await this.db.getSchema().getTableSchema(table);
        const primaryKeys = tableSchema?.getPrimaryKey() ?? [];
        const isGenerated = (name: string): boolean => tableSchema?.getColumn(name)?.isAutoIncrement() === true;
        const result: Record<string, unknown> = {};

        if (isQuery(columns) === true && primaryKeys.some((name) => isGenerated(name) === false) === true) {
            throw new NotSupportedError(
                'Command.insertReturningPks() is not supported by MySQL for tables without auto increment when inserting sub-query.',
            );
        }

        await (await this.insert(table, columns)).execute();

        for (const name of primaryKeys) {
            result[name] = isGenerated(name) === true
                ? this.db.getLastInsertId()
                : (columns as IColumnValues)[name] ?? tableSchema?.getColumn(name)?.getDefaultValue() ?? null;
        }

        return result;
    }

    /**
     * The rows of the statement, to read one after the other. The statement is the one the command holds now; it
     * is run when the reading starts.
     *
     *     for await (const row of command.query()) { … }
     */
    query(): DataReader {
        const command = new Command(this.db);

        command.sql = this.sql;
        command.params = { ...this.params };

        return new DataReader(async () => (await command.queryInternal()).rows);
    }

    /**
     * Run the statement and give all its rows.
     */
    async queryAll(): Promise<Array<Record<string, unknown>>> {
        return (await this.queryInternal()).rows;
    }

    /**
     * Run the statement and give the first column of its rows.
     */
    async queryColumn(): Promise<unknown[]> {
        const result = await this.queryInternal();
        const [column] = result.columns;

        return result.rows.map((row) => row[column]);
    }

    /**
     * Run the statement and give its first row, `null` when it gives none.
     */
    async queryOne(): Promise<Record<string, unknown> | null> {
        const [row] = (await this.queryInternal()).rows;

        return row ?? null;
    }

    /**
     * Run the statement and give the first column of its first row: `null` when the column is `NULL`, `false` when
     * the statement gives no row.
     */
    async queryScalar(): Promise<unknown> {
        const result = await this.queryInternal();
        const [row] = result.rows;

        return row === undefined ? false : row[result.columns[0]] ?? null;
    }

    /**
     * Set the SQL of the command as it is written, the parameters bound so far dropped.
     */
    setRawSql(sql: string): this {
        if (sql !== this.sql) {
            this.reset();
            this.sql = sql;
        }

        return this;
    }

    /**
     * Set the SQL of the command, its `{{%table}}` and `[[column]]` quoted, the parameters bound so far dropped.
     */
    setSql(sql: string): this {
        this.reset();
        this.sql = this.getQueryBuilder().getQuoter().quoteSql(sql);

        return this;
    }

    /**
     * Set the command to update the rows of a table a condition gives, all of them without a condition.
     *
     * @param columns the new values by column name
     * @param from other tables the update reads
     * @param params the parameters of the condition
     */
    async update(table: string, columns: IColumnValues, condition: ICondition = '', from: unknown = null, params: IParams = {}): Promise<this> {
        const bound: IBoundParams = { ...params };
        const sql = await this.getQueryBuilder().update(table, columns, condition, from, bound);

        return this.setSql(sql).bindValues(bound);
    }

    /**
     * Set the command to insert a row, or to update the one that holds the same unique values.
     *
     * @param updateColumns `true` updates every inserted column that is not unique, `false` leaves the existing row,
     * values by column name are the ones to update with
     */
    async upsert(table: string, insertColumns: IColumnValues | Query, updateColumns: IColumnValues | boolean = true): Promise<this> {
        const params: IBoundParams = {};
        const sql = await this.getQueryBuilder().upsert(table, insertColumns, updateColumns, params);

        return this.setSql(sql).bindValues(params);
    }

    /**
     * Insert a row or update the one that holds the same unique values, and give the row as the table holds it
     * after. The upsert and the `SELECT` that reads the row are two statements, run one after the other on the
     * connection. The values come as the server gives them; the columns of the schema convert them.
     *
     * @param returnColumns the columns to read, all the columns of the table when absent
     * @returns the values by column name, empty when there is no column to read or no row to give
     * @throws NotSupportedError for what MySQL cannot read back: a unique value updated to another one, a `null`
     * unique value, a query inserted in a table without an auto-increment
     */
    async upsertReturning(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        returnColumns: string[] | null = null,
    ): Promise<Record<string, unknown>> {
        const returned = returnColumns ?? (await this.db.getTableSchema(table))?.getColumnNames() ?? [];
        let row: Record<string, unknown> = {};

        if (returned.length === 0) {
            await (await this.upsert(table, insertColumns, updateColumns)).execute();
        } else {
            const params: IBoundParams = {};
            const [upsert, select] = await this.getQueryBuilder().upsertReturningStatements(table, insertColumns, updateColumns, returned, params);

            await this.setSql(upsert).bindValues(this.statementParams(upsert, params)).execute();

            if (select !== null) {
                row = await this.setSql(select).bindValues(this.statementParams(select, params)).queryOne() ?? {};
            }
        }

        return row;
    }

    /**
     * Insert a row or update the one that holds the same unique values, and give the values of its primary key.
     *
     * @returns the values by column name, empty for a table without a primary key
     */
    async upsertReturningPks(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
    ): Promise<Record<string, unknown>> {
        const primaryKeys = (await this.db.getSchema().getTableSchema(table))?.getPrimaryKey() ?? [];

        return await this.upsertReturning(table, insertColumns, updateColumns, primaryKeys);
    }

    /**
     * The type a value is bound with: the one of a boolean, of an integer, of `null`, of bytes; a string for
     * anything else, a float too.
     */
    protected getDataType(value: unknown): DataType {
        let dataType = DataType.STRING;

        if (typeof value === 'boolean') {
            dataType = DataType.BOOLEAN;
        } else if (typeof value === 'bigint' || (typeof value === 'number' && isPhpInteger(value) === true)) {
            dataType = DataType.INTEGER;
        } else if (value === null || value === undefined) {
            dataType = DataType.NULL;
        } else if (value instanceof Uint8Array) {
            dataType = DataType.LOB;
        }

        return dataType;
    }

    protected getQueryBuilder(): QueryBuilder {
        return this.db.getQueryBuilder();
    }

    /**
     * Send the statement to the server. An error of the server is raised with the SQL that was run.
     *
     * @throws QueryError
     */
    protected async queryInternal(): Promise<IStatementResult> {
        let result: IStatementResult;

        try {
            result = await this.db.send(this.sql, this.params);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);

            throw new QueryError(`${message}\nThe SQL being executed was: ${this.getRawSql()}`, { cause: error });
        }

        return result;
    }

    protected reset(): void {
        this.sql = '';
        this.params = {};
    }

    /**
     * The parameters a SQL holds the placeholder of, among the ones bound for several statements.
     */
    protected statementParams(sql: string, params: IBoundParams): IBoundParams {
        const parser = new SqlParser(sql);
        const held = new Set<string>();
        let found = parser.getNextPlaceholder();

        while (found !== null) {
            held.add(found.placeholder);
            found = parser.getNextPlaceholder();
        }

        return Object.fromEntries(Object.entries(params).filter(([name]) => held.has(name.charAt(0) === ':' ? name : `:${name}`) === true));
    }
}
