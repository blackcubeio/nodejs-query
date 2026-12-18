/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPlainObject, PHP_ASCII_SPACE, phpTrim } from '@blackcube/nodejs-php-compat';
import type { AbstractColumn } from './column';
import { isExpression } from './is-expression';
import { isQuery } from './is-query';
import { keyedList } from './keyed-list';
import type { Query } from './query';
import type { QueryBuilder } from './query-builder';
import { InvalidArgumentError, NotSupportedError } from './query.errors';
import type { IBoundParams, ICondition, IExpression } from './query.interfaces';
import type { Quoter } from './quoter';
import type { Schema } from './schema';
import type { TableSchema } from './table-schema';

/**
 * The values of a row to write, by column name.
 */
export type IColumnValues = Record<string, unknown>;

/**
 * A row of a batch: its values in a list, in the order of the columns, or by column name.
 */
export type IBatchRow = unknown[] | IColumnValues | Map<string, unknown>;

/**
 * A column of a `SELECT` followed by its alias: `COUNT(*) AS total`, `user.name name`.
 */
const SELECT_ALIAS = new RegExp(`^([^\\n]*?)(?:${PHP_ASCII_SPACE}+[aA][sS]${PHP_ASCII_SPACE}+|${PHP_ASCII_SPACE}+)([A-Za-z0-9_\\-.]+)\\n?$`);

const LIST_SEPARATOR = new RegExp(`${PHP_ASCII_SPACE}*,${PHP_ASCII_SPACE}*`);

const NULL_VALUE = 'NULL';

/**
 * Builds the SQL that writes: `INSERT`, `UPDATE`, `DELETE`, and the upsert of MySQL and MariaDB — the port of
 * `Yiisoft\Db\QueryBuilder\AbstractDMLQueryBuilder` and of `Yiisoft\Db\Mysql\DMLQueryBuilder`.
 *
 * A value is converted by the column it goes to, read from the schema of the table (`dbTypecast`), then written as
 * the query builder writes a value: a string bound, a number in the SQL. Without a schema, or for a column the
 * table does not have, the value is written as it is. Reading the schema asks the server: the methods that do are
 * asynchronous.
 */
export class DMLQueryBuilder {
    /**
     * @param schema the schema the columns are read from; without one no value is converted
     */
    constructor(
        protected readonly queryBuilder: QueryBuilder,
        protected readonly quoter: Quoter,
        protected readonly schema: Schema | null = null,
    ) {
    }

    /**
     * The SQL that deletes the rows of a table a condition gives, all of them without a condition.
     */
    delete(table: string, condition: ICondition | null, params: IBoundParams): string {
        const sql = `DELETE FROM ${this.quoter.quoteTableName(table)}`;
        const where = this.queryBuilder.buildWhere(condition, params);

        return where === '' ? sql : `${sql} ${where}`;
    }

    /**
     * The SQL that inserts a row, or the rows a query gives (`INSERT INTO … SELECT`).
     *
     * @param columns the values by column name, or a query that names what it selects
     * @param params the parameters bound so far, the ones of the values are added to them
     */
    async insert(table: string, columns: IColumnValues | Query, params: IBoundParams = {}): Promise<string> {
        const [names, placeholders, values] = await this.prepareInsertValues(table, columns, params);
        const quotedNames = names.map((name) => this.quoter.quoteColumnName(name));
        const into = quotedNames.length > 0 ? ` (${quotedNames.join(', ')})` : '';
        const written = placeholders.length > 0 ? ` VALUES (${placeholders.join(', ')})` : ` ${values}`;

        return `INSERT INTO ${this.quoter.quoteTableName(table)}${into}${written}`;
    }

    /**
     * The SQL that inserts several rows at once, empty without a row.
     *
     * @param rows the rows: lists of values in the order of the columns, or values by column name
     * @param columns the column names; the names of the first row when absent
     */
    async insertBatch(table: string, rows: Iterable<IBatchRow>, columns: string[] = [], params: IBoundParams = {}): Promise<string> {
        const list = [...rows];
        let sql = '';

        if (list.length > 0) {
            const columnNames = this.extractColumnNames(list, columns);
            const values = await this.prepareBatchInsertValues(table, list, columnNames, params);
            const quotedNames = [...columnNames.values()].map((name) => this.quoter.quoteColumnName(name));
            const into = quotedNames.length > 0 ? ` (${quotedNames.join(', ')})` : '';

            sql = `INSERT INTO ${this.quoter.quoteTableName(table)}${into} VALUES (${values.join('), (')})`;
        }

        return sql;
    }

    /**
     * The SQL that updates the rows of a table a condition gives, all of them without a condition.
     *
     * @param columns the new values by column name
     * @param from other tables the update reads: the columns are then written with the name of the table
     */
    async update(
        table: string,
        columns: IColumnValues,
        condition: ICondition | null,
        from: unknown = null,
        params: IBoundParams = {},
    ): Promise<string> {
        let sql = `UPDATE ${this.quoter.quoteTableName(table)}`;

        if (from !== null && from !== undefined) {
            const tables = keyedList(typeof from === 'string' ? phpTrim(from).split(LIST_SEPARATOR).filter((part) => part !== '') : from);
            const fromClause = this.queryBuilder.buildFrom(tables as Parameters<QueryBuilder['buildFrom']>[0], params);

            sql = `${sql}, ${fromClause.slice(5)}`;
        }

        const sets = await this.prepareUpdateSets(table, columns, params, from !== null && from !== undefined);
        const where = this.queryBuilder.buildWhere(condition, params);

        sql = `${sql} SET ${sets.join(', ')}`;

        return where === '' ? sql : `${sql} ${where}`;
    }

    /**
     * The SQL that inserts a row, or updates the one that holds the same unique values (`ON DUPLICATE KEY UPDATE`).
     * A table without a unique index the columns cover gets a plain `INSERT`.
     *
     * @param updateColumns `true` updates every inserted column that is not unique, `false` leaves the existing row
     * (`INSERT IGNORE`), values by column name are the ones to update with
     */
    async upsert(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        params: IBoundParams = {},
    ): Promise<string> {
        const [uniqueNames, , updateNames] = await this.prepareUpsertColumns(table, insertColumns, updateColumns);
        const isNothingToUpdate = updateColumns === false
            || (typeof updateColumns === 'object' && Object.keys(updateColumns).length === 0)
            || (updateNames !== null && updateNames.length === 0);
        let sql: string;

        if (uniqueNames.length === 0) {
            sql = await this.insert(table, insertColumns, params);
        } else if (isNothingToUpdate === true) {
            sql = `INSERT IGNORE${(await this.insert(table, insertColumns, params)).slice(6)}`;
        } else {
            const [names, placeholders, selected] = await this.prepareInsertValues(table, insertColumns, params);
            const fields = names.map((name) => this.quoter.quoteColumnName(name)).join(', ');
            const values = placeholders.length > 0
                ? this.buildSimpleSelect(new Map(names.map((name, index) => [name, placeholders[index]])))
                : selected;
            const updates = await this.prepareUpsertSets(table, updateColumns as IColumnValues | true, updateNames, params);

            sql = `INSERT INTO ${this.quoter.quoteTableName(table)} (${fields}) SELECT ${fields} FROM (${values}) AS EXCLUDED`
                + ` ON DUPLICATE KEY UPDATE ${updates.join(', ')}`;
        }

        return sql;
    }

    /**
     * The SQL of an upsert followed by the one that reads the row it has written: two statements joined by `;`, as
     * the PHP sends them.
     *
     * @param returnColumns the columns to read, all the columns of the table when absent
     */
    async upsertReturning(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        returnColumns: string[] | null = null,
        params: IBoundParams = {},
    ): Promise<string> {
        const [upsert, select] = await this.upsertReturningStatements(table, insertColumns, updateColumns, returnColumns, params);

        return select === null ? upsert : `${upsert};${select}`;
    }

    /**
     * The two statements of `upsertReturning()`: the upsert, and the `SELECT` that reads the row it has written —
     * by the identifier the server has generated, or by the unique values that were inserted. `null` in the place
     * of the second one when there is no column to read.
     *
     * @throws NotSupportedError for what MySQL cannot read back: a unique value updated to another one, a `null`
     * unique value, a query inserted in a table without an auto-increment
     */
    async upsertReturningStatements(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean = true,
        returnColumns: string[] | null = null,
        params: IBoundParams = {},
    ): Promise<[upsert: string, select: string | null]> {
        const tableSchema = this.schema === null ? null : await this.schema.getTableSchema(table);
        const returned = returnColumns ?? tableSchema?.getColumnNames() ?? [];
        let statements: [string, string | null];

        if (returned.length === 0) {
            statements = [await this.upsert(table, insertColumns, updateColumns, params), null];
        } else if (tableSchema === null) {
            throw new InvalidArgumentError(`Table not found: '${table}'.`);
        } else {
            const [uniqueNames, insertNames] = await this.prepareUpsertColumns(table, insertColumns, updateColumns);
            const primaryKeys = tableSchema.getPrimaryKey();
            const uniqueColumns = primaryKeys.length > 0 ? primaryKeys : uniqueNames;
            const inserted = isQuery(insertColumns) === true
                ? insertColumns
                : Object.fromEntries(Object.values(insertColumns).map((value, index) => [insertNames[index], value]));

            if (uniqueColumns.length === 0) {
                const upsert = await this.upsert(table, inserted, updateColumns, params);
                const returnValues = this.prepareColumnValues(tableSchema, returned, inserted, params);

                statements = [upsert, this.buildSimpleSelect(returnValues)];
            } else {
                statements = await this.upsertReturningUnique(table, tableSchema, inserted, updateColumns, returned, uniqueColumns, params);
            }
        }

        return statements;
    }

    /**
     * A `SELECT` of values written in the SQL, each one under its column name.
     */
    protected buildSimpleSelect(columns: Map<string, string>): string {
        const selected = [...columns].map(([name, value]) => `${value} AS ${this.quoter.quoteSimpleColumnName(name)}`);

        return `SELECT ${selected.join(', ')}`;
    }

    /**
     * The column names of a batch, under the key each row gives its values with: the given names under their index;
     * without them the names of the first row, each under itself; none when the first row is a list.
     */
    protected extractColumnNames(rows: IBatchRow[], columns: string[]): Map<string, string> {
        const normalized = this.getNormalizedColumnNames(columns);
        let columnNames = new Map(normalized.map((name, index) => [String(index), name]));

        if (normalized.length === 0) {
            const keys = this.rowEntries(rows[0]).map(([key]) => key);

            columnNames = keys.includes('0') === true ? new Map() : new Map(keys.map((key) => [key, key]));
        }

        return columnNames;
    }

    /**
     * The names without their table and their quotes: `user.[[name]]` → `name`.
     */
    protected getNormalizedColumnNames(columns: string[]): string[] {
        return columns.map((name) => this.quoter.unquoteSimpleColumnName(this.quoter.ensureColumnName(name)));
    }

    /**
     * The column names a query gives to an `INSERT INTO … SELECT`: the alias of each selected column, its name
     * without one.
     *
     * @throws InvalidArgumentError when the query selects nothing or `*`
     */
    protected getQueryColumnNames(query: Query, params: IBoundParams): string[] {
        const select = query.getSelect();
        const names: string[] = [];

        if (select.size === 0 || [...select.values()].includes('*') === true) {
            throw new InvalidArgumentError('Expected select query object with enumerated (named) parameters');
        }

        for (const [title, selected] of select) {
            if (typeof title === 'string') {
                names.push(title);
            } else {
                const field = isExpression(selected) === true ? this.queryBuilder.buildExpression(selected as IExpression, params) : String(selected);
                const matches = SELECT_ALIAS.exec(field);

                names.push(matches === null ? field : matches[2]);
            }
        }

        return this.getNormalizedColumnNames(names);
    }

    /**
     * The unique columns the given columns cover: the columns of every unique index of the table — the primary key
     * among them — whose columns are all given.
     */
    protected async getTableUniqueColumnNames(table: string, columns: string[]): Promise<string[]> {
        const indexes = this.schema === null ? new Map() : await this.schema.getTableUniques(table);
        const names: string[] = [];

        for (const index of indexes.values()) {
            if (index.columnNames.every((name: string) => columns.includes(name)) === true) {
                names.push(...index.columnNames);
            }
        }

        return [...new Set(names)];
    }

    /**
     * The values by column name, the names without their table and their quotes.
     */
    protected normalizeColumnNames(columns: IColumnValues): Map<string, unknown> {
        const names = this.getNormalizedColumnNames(Object.keys(columns));

        return new Map(Object.values(columns).map((value, index) => [names[index], value]));
    }

    /**
     * The rows of a batch written for the `VALUES` of an `INSERT`: the values of a row in the order of the columns,
     * joined by a comma. A column a row does not give is written empty, as the PHP does.
     */
    protected async prepareBatchInsertValues(
        table: string,
        rows: IBatchRow[],
        columnNames: Map<string, string>,
        params: IBoundParams,
    ): Promise<string[]> {
        const names = [...columnNames.values()];
        const tableColumns = await this.tableColumns(table);
        const values: string[] = [];

        for (const row of rows) {
            const placeholders = new Map<string, string>(names.map((name) => [name, '']));
            let index = 0;

            for (const [key, raw] of this.rowEntries(row)) {
                const columnName = columnNames.get(key) ?? (names.includes(key) === true ? key : names[index] ?? String(index));
                const column = tableColumns.get(columnName);

                placeholders.set(columnName, this.queryBuilder.buildValue(column === undefined ? raw : column.dbTypecast(raw), params));
                index += 1;
            }

            values.push([...placeholders.values()].join(', '));
        }

        return values;
    }

    /**
     * The values to select after an upsert, written in the SQL, by column name: `LAST_INSERT_ID()` for the column
     * the server increments, the inserted value or the default one for the others.
     *
     * @throws NotSupportedError for a query inserted in a table without an auto-increment
     */
    protected prepareColumnValues(
        tableSchema: TableSchema,
        columnNames: string[],
        insertColumns: IColumnValues | Query,
        params: IBoundParams,
    ): Map<string, string> {
        const columnValues = new Map<string, string>();

        for (const name of columnNames) {
            const column = tableSchema.getColumn(name);

            if (column === null) {
                throw new InvalidArgumentError(`Column not found: '${name}'.`);
            }

            if (column.isAutoIncrement() === true) {
                columnValues.set(name, 'LAST_INSERT_ID()');
            } else if (isQuery(insertColumns) === true) {
                throw new NotSupportedError(
                    'DMLQueryBuilder.upsertReturning() is not supported by MySQL for tables without auto increment when inserting sub-query.',
                );
            } else {
                const value = (insertColumns as IColumnValues)[name] ?? column.getDefaultValue();

                columnValues.set(name, this.queryBuilder.buildValue(value, params));
            }
        }

        return columnValues;
    }

    /**
     * The column names of an `INSERT`, the values written in the SQL for its `VALUES`, or — for a query, or without
     * a column — what stands in the place of the `VALUES`.
     */
    protected async prepareInsertValues(
        table: string,
        columns: IColumnValues | Query,
        params: IBoundParams,
    ): Promise<[names: string[], placeholders: string[], values: string]> {
        let names: string[] = [];
        const placeholders: string[] = [];
        let values = '';

        if (isQuery(columns) === true) {
            names = this.getQueryColumnNames(columns as Query, params);

            const [sql, built] = this.queryBuilder.build(columns as Query, params);

            Object.assign(params, built);
            values = sql;
        } else if (Object.keys(columns).length === 0) {
            values = 'VALUES ()';
        } else {
            const tableColumns = await this.tableColumns(table);

            for (const [name, raw] of this.normalizeColumnNames(columns as IColumnValues)) {
                const column = tableColumns.get(name);

                names.push(name);
                placeholders.push(this.queryBuilder.buildValue(column === undefined ? raw : column.dbTypecast(raw), params));
            }
        }

        return [names, placeholders, values];
    }

    /**
     * The `column=value` of an `UPDATE`, each value converted by its column.
     *
     * @param useTableName write every column with the name of the table
     */
    protected async prepareUpdateSets(table: string, columns: IColumnValues, params: IBoundParams, useTableName = false): Promise<string[]> {
        const tableColumns = await this.tableColumns(table);
        const columnPrefix = useTableName === true ? `${this.quoter.quoteTableName(table)}.` : '';
        const sets: string[] = [];

        for (const [name, raw] of this.normalizeColumnNames(columns)) {
            const column = tableColumns.get(name);
            const builtValue = this.queryBuilder.buildValue(column === undefined ? raw : column.dbTypecast(raw), params);

            sets.push(`${columnPrefix}${this.quoter.quoteSimpleColumnName(name)}=${builtValue}`);
        }

        return sets;
    }

    /**
     * The unique columns an upsert relies on, the columns it inserts, and the ones it updates when it updates all
     * of them: the inserted columns that are not unique. `null` when the columns to update are given.
     */
    protected async prepareUpsertColumns(
        table: string,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean,
    ): Promise<[uniqueNames: string[], insertNames: string[], updateNames: string[] | null]> {
        const insertNames = isQuery(insertColumns) === true
            ? this.getQueryColumnNames(insertColumns as Query, {})
            : this.getNormalizedColumnNames(Object.keys(insertColumns));
        const uniqueNames = await this.getTableUniqueColumnNames(table, insertNames);

        return [uniqueNames, insertNames, updateColumns === true ? insertNames.filter((name) => uniqueNames.includes(name) === false) : null];
    }

    /**
     * The `column=value` of the update of an upsert: the inserted value of every column to update, or the given
     * values.
     */
    protected async prepareUpsertSets(
        table: string,
        updateColumns: IColumnValues | true,
        updateNames: string[] | null,
        params: IBoundParams,
    ): Promise<string[]> {
        let sets: string[];

        if (updateColumns === true) {
            sets = (updateNames ?? []).map((name) => {
                const quotedName = this.quoter.quoteSimpleColumnName(name);

                return `${quotedName}=EXCLUDED.${quotedName}`;
            });
        } else {
            sets = await this.prepareUpdateSets(table, updateColumns, params);
        }

        return sets;
    }

    /**
     * The values of a row of a batch under their key: the index of a list, the name of a plain object or of a map.
     */
    protected rowEntries(row: IBatchRow): Array<[string, unknown]> {
        let entries: Array<[string, unknown]>;

        if (row instanceof Map) {
            entries = [...row].map(([key, value]) => [String(key), value]);
        } else if (isPlainObject(row) === true) {
            entries = Object.entries(row as IColumnValues);
        } else {
            entries = [...(row as unknown[])].map((value, index) => [String(index), value]);
        }

        return entries;
    }

    /**
     * The columns of a table by name, none without a schema or for a table that does not exist.
     */
    protected async tableColumns(table: string): Promise<Map<string, AbstractColumn>> {
        const tableSchema = this.schema === null ? null : await this.schema.getTableSchema(table);

        return tableSchema?.getColumns() ?? new Map();
    }

    /**
     * The two statements of an upsert that reads back a row found by its unique values.
     *
     * @param uniqueColumns the primary key of the table, or the unique columns the inserted ones cover
     */
    protected async upsertReturningUnique(
        table: string,
        tableSchema: TableSchema,
        insertColumns: IColumnValues | Query,
        updateColumns: IColumnValues | boolean,
        returnColumns: string[],
        uniqueColumns: string[],
        params: IBoundParams,
    ): Promise<[upsert: string, select: string]> {
        const quotedTable = this.quoter.quoteTableName(table);
        let updated = updateColumns;

        if (typeof updateColumns === 'object') {
            const uniqueUpdateNames = Object.keys(updateColumns).filter((name) => uniqueColumns.includes(name) === true);
            const isSameValue = (name: string): boolean => isQuery(insertColumns) === false
                && Object.hasOwn(insertColumns, name) === true
                && (insertColumns as IColumnValues)[name] === updateColumns[name];

            if (uniqueUpdateNames.every(isSameValue) === false) {
                throw new NotSupportedError(
                    'DMLQueryBuilder.upsertReturning() is not supported by MySQL when updating different primary key or unique values.',
                );
            }

            updated = Object.fromEntries(Object.entries(updateColumns).filter(([name]) => uniqueUpdateNames.includes(name) === false));
        }

        let upsert = await this.upsert(table, insertColumns, updated, params);
        const primaryKeys = tableSchema.getPrimaryKey();

        if (primaryKeys.length === 1 && tableSchema.getColumn(primaryKeys[0])?.isAutoIncrement() === true) {
            const id = this.quoter.quoteSimpleColumnName(primaryKeys[0]);
            const setLastInsertId = `${id}=LAST_INSERT_ID(${quotedTable}.${id})`;

            if (upsert.startsWith('INSERT IGNORE INTO') === true) {
                upsert = `INSERT${upsert.slice(13)} ON DUPLICATE KEY UPDATE ${setLastInsertId}`;
            } else if (upsert.includes(' ON DUPLICATE KEY UPDATE ') === true) {
                upsert = `${upsert}, ${setLastInsertId}`;
            }
        }

        const uniqueValues = this.prepareColumnValues(tableSchema, uniqueColumns, insertColumns, params);
        let select: string;

        if (returnColumns.every((name) => uniqueValues.has(name)) === true) {
            select = this.buildSimpleSelect(new Map([...uniqueValues].filter(([name]) => returnColumns.includes(name) === true)));
        } else {
            const conditions: string[] = [];

            for (const [name, value] of uniqueValues) {
                if (value === NULL_VALUE) {
                    throw new NotSupportedError(
                        'DMLQueryBuilder.upsertReturning() is not supported by MySQL when inserting `null` primary key or unique values.',
                    );
                }

                conditions.push(`${this.quoter.quoteSimpleColumnName(name)} = ${value}`);
            }

            const quotedReturnColumns = returnColumns.map((name) => this.quoter.quoteSimpleColumnName(name));

            select = `SELECT ${quotedReturnColumns.join(', ')} FROM ${quotedTable} WHERE ${conditions.join(' AND ')}`;
        }

        return [upsert, select];
    }
}
