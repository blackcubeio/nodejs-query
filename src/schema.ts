/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isPhpTruthy, PHP_ASCII_SPACE, phpTrim } from '@blackcube/nodejs-php-compat';
import type { AbstractColumn } from './column';
import type { Connection } from './connection';
import type { IColumnInfo, IIndex } from './query.interfaces';
import { TableSchema } from './table-schema';

/**
 * The columns of a table, as the server tells them.
 */
const COLUMNS_SQL = [
    'SELECT',
    '    `COLUMN_NAME`,',
    '    `COLUMN_DEFAULT`,',
    '    `IS_NULLABLE`,',
    '    `CHARACTER_SET_NAME`,',
    '    `COLLATION_NAME`,',
    '    `COLUMN_TYPE`,',
    '    `COLUMN_KEY`,',
    '    `EXTRA`,',
    '    `COLUMN_COMMENT`',
    'FROM `INFORMATION_SCHEMA`.`COLUMNS`',
    'WHERE `TABLE_SCHEMA` = COALESCE(:schemaName, DATABASE())',
    '    AND `TABLE_NAME` = :tableName',
    'ORDER BY `ORDINAL_POSITION`',
].join('\n');

/**
 * The columns of the indexes of a table, in their order in each index.
 */
const INDEXES_SQL = [
    'SELECT',
    '    `s`.`INDEX_NAME` AS `name`,',
    '    `s`.`COLUMN_NAME` AS `column_name`,',
    '    `s`.`NON_UNIQUE` ^ 1 AS `is_unique`,',
    '    `s`.`INDEX_NAME` = \'PRIMARY\' AS `is_primary_key`',
    'FROM `information_schema`.`STATISTICS` AS `s`',
    'WHERE',
    '    `s`.`TABLE_SCHEMA` = COALESCE(:schemaName, DATABASE()) AND',
    '    `s`.`INDEX_SCHEMA` = `s`.`TABLE_SCHEMA` AND',
    '    `s`.`TABLE_NAME` = :tableName',
    'ORDER BY `s`.`SEQ_IN_INDEX` ASC',
].join('\n');

/**
 * The check MariaDB adds to a column created as `JSON`, which it stores as a `LONGTEXT`.
 */
const JSON_CHECK_PATTERN = new RegExp(`json_valid\\([\`"]([^\\n]+)[\`"]${PHP_ASCII_SPACE}*\\)`, 'gi');

/**
 * The marker MySQL puts before the extra of a column whose default is an expression.
 */
const DEFAULT_GENERATED = 'DEFAULT_GENERATED';

/**
 * Reads the schema of the tables of a MySQL or MariaDB server: columns, indexes, primary key — the port of
 * `Yiisoft\Db\Mysql\Schema`, for what the models read of it. A schema that was read is kept in memory for an hour
 * (`setCacheDuration()`), as `Yiisoft\Db\Cache\SchemaCache` keeps it; a table that does not exist is asked again at
 * every call.
 *
 *     const table = await connection.getSchema().getTableSchema('{{%contents}}');
 *     const kept = connection.getSchema().getCachedTableSchema('{{%contents}}');
 */
export class Schema {
    private readonly tableSchemas = new Map<string, TableSchema>();

    private readonly tableIndexes = new Map<string, Map<string, IIndex>>();

    private readonly tableSchemaTimes = new Map<string, number>();

    private readonly tableIndexTimes = new Map<string, number>();

    private cacheDuration: number | null = 3600;

    constructor(protected readonly db: Connection) {
    }

    /**
     * The number of seconds a schema that was read stays valid, `null` when it never expires.
     */
    getCacheDuration(): number | null {
        return this.cacheDuration;
    }

    /**
     * The schema of a table as it was last read, without asking the server: `null` when it was never read. It is given
     * whatever its age: its expiry makes the next `getTableSchema()` read it again.
     *
     * @param name the table, in the `{{%table}}` notation or not
     */
    getCachedTableSchema(name: string): TableSchema | null {
        return this.tableSchemas.get(this.clearFullName(name)) ?? null;
    }

    /**
     * The indexes of a table, by name.
     *
     * @param name the table, in the `{{%table}}` notation or not
     * @param refresh ask the server again
     */
    async getTableIndexes(name: string, refresh = false): Promise<Map<string, IIndex>> {
        const rawName = this.clearFullName(name);
        let indexes = this.tableIndexes.get(rawName);

        if (indexes === undefined || refresh === true || this.isExpired(this.tableIndexTimes.get(rawName)) === true) {
            indexes = await this.readTableIndexes(rawName);
            this.tableIndexes.set(rawName, indexes);
            this.tableIndexTimes.set(rawName, Date.now());
        }

        return indexes;
    }

    /**
     * The index of the primary key of a table, `null` when it has none.
     */
    async getTablePrimaryKey(name: string, refresh = false): Promise<IIndex | null> {
        const indexes = await this.getTableIndexes(name, refresh);

        return [...indexes.values()].find((index) => index.isPrimaryKey === true) ?? null;
    }

    /**
     * The schema of a table, `null` when the table does not exist.
     *
     * @param name the table, in the `{{%table}}` notation or not
     * @param refresh ask the server again
     */
    async getTableSchema(name: string, refresh = false): Promise<TableSchema | null> {
        const rawName = this.clearFullName(name);
        const isStale = refresh === true || this.isExpired(this.tableSchemaTimes.get(rawName)) === true;
        let tableSchema = isStale === true ? null : this.tableSchemas.get(rawName) ?? null;

        if (isStale === true) {
            this.refreshTableSchema(rawName);
        }

        if (tableSchema === null) {
            tableSchema = await this.readTableSchema(rawName);

            if (tableSchema !== null) {
                this.tableSchemas.set(rawName, tableSchema);
                this.tableSchemaTimes.set(rawName, Date.now());
            }
        }

        return tableSchema;
    }

    /**
     * The unique indexes of a table, the primary key among them, by name.
     */
    async getTableUniques(name: string, refresh = false): Promise<Map<string, IIndex>> {
        const indexes = await this.getTableIndexes(name, refresh);

        return new Map([...indexes].filter(([, index]) => index.isUnique === true));
    }

    /**
     * Forget every schema that was read.
     */
    refresh(): void {
        this.tableSchemas.clear();
        this.tableIndexes.clear();
        this.tableSchemaTimes.clear();
        this.tableIndexTimes.clear();
    }

    /**
     * Forget the schema of a table.
     */
    refreshTableSchema(name: string): void {
        const rawName = this.clearFullName(name);

        this.tableSchemas.delete(rawName);
        this.tableIndexes.delete(rawName);
        this.tableSchemaTimes.delete(rawName);
        this.tableIndexTimes.delete(rawName);
    }

    /**
     * Set the number of seconds a schema that was read stays valid: an hour by default, `null` for a schema that
     * never expires.
     */
    setCacheDuration(value: number | null): this {
        this.cacheDuration = value;

        return this;
    }

    /**
     * Whether what was read at a time is past the cache duration; what was never read is not.
     *
     * @param readAt the time of the reading, in milliseconds
     */
    protected isExpired(readAt: number | undefined): boolean {
        return readAt !== undefined && this.cacheDuration !== null && Date.now() - readAt >= this.cacheDuration * 1000;
    }

    /**
     * The name of a table as the server knows it, with its schema when it has one: `{{%user}}` → `<prefix>user`.
     */
    protected clearFullName(fullName: string): string {
        const quoter = this.db.getQuoter();
        const parts = quoter.getTableNameParts(fullName);
        const rawName = quoter.getRawTableName(parts.name);
        const schemaName = parts.schemaName ?? '';

        return schemaName === '' ? rawName : `${quoter.getRawTableName(schemaName)}.${rawName}`;
    }

    /**
     * A column from the row the server gives for it.
     *
     * @param info the row, its keys in lower case
     */
    protected async column(info: Record<string, string | null>): Promise<AbstractColumn> {
        const serverExtra = info.extra ?? '';
        const columnType = info.column_type ?? '';
        const extra = phpTrim(serverExtra.replace(/auto_increment/gi, ''));
        const columnInfo: IColumnInfo = {
            autoIncrement: /auto_increment/i.test(serverExtra),
            characterSet: info.character_set_name,
            collation: info.collation_name,
            comment: info.column_comment === '' ? null : info.column_comment,
            defaultValueRaw: info.column_default,
            extra: extra === '' ? null : extra,
            name: info.column_name,
            notNull: info.is_nullable !== 'YES',
            primaryKey: info.column_key === 'PRI',
            unique: info.column_key === 'UNI',
        };

        if (columnType.slice(0, 9).toLowerCase() === 'timestamp') {
            columnInfo.dbTimezone = await this.db.getServerInfo().getTimezone();
        }

        const column = this.db.getColumnFactory().fromDefinition(columnType, columnInfo);

        if (extra.startsWith(DEFAULT_GENERATED) === true) {
            const generated = phpTrim(extra.slice(DEFAULT_GENERATED.length + 1));

            column.extra(generated === '' ? null : generated);
        }

        return column;
    }

    /**
     * The statement that creates a table, as the server writes it; empty when the server refuses to tell.
     */
    protected async createTableSql(table: TableSchema): Promise<string> {
        let sql = '';

        try {
            const row = await this.db.createCommand(`SHOW CREATE TABLE ${this.db.getQuoter().quoteTableName(table.getFullName())}`).queryOne();
            const values = Object.values(row ?? {});

            sql = String(row?.['Create Table'] ?? values[1] ?? '');
        } catch (error: unknown) {
            sql = '';
        }

        return sql;
    }

    /**
     * The columns MariaDB stores as a `LONGTEXT` with a JSON check: created as `JSON`, read as `JSON`.
     */
    protected async jsonColumnNames(table: TableSchema): Promise<string[]> {
        const sql = await this.createTableSql(table);

        return Array.from(sql.matchAll(JSON_CHECK_PATTERN), (matches) => matches[1]);
    }

    /**
     * Read the columns of a table from the server and set them in its schema.
     *
     * @returns whether the table exists
     */
    protected async readColumns(table: TableSchema): Promise<boolean> {
        const schemaName = table.getSchemaName();
        const rows = await this.db.createCommand(COLUMNS_SQL, {
            ':schemaName': schemaName === '' ? null : schemaName,
            ':tableName': table.getName(),
        }).queryAll();

        if (rows.length > 0) {
            const jsonColumns = await this.jsonColumnNames(table);
            const isMariaDb = (await this.db.getServerInfo().getVersion()).includes('MariaDB');

            for (const row of rows) {
                const info = this.inLowerCase(row);
                const name = info.column_name ?? '';

                if (jsonColumns.includes(name) === true) {
                    info.column_type = 'json';
                }

                if (isMariaDb === true && info.column_default === 'NULL') {
                    info.column_default = null;
                }

                const column = await this.column(info);

                table.column(name, column);

                if (column.isPrimaryKey() === true && column.isAutoIncrement() === true) {
                    table.sequenceName('');
                }
            }
        }

        return rows.length > 0;
    }

    /**
     * Read the indexes of a table from the server.
     *
     * @param tableName the name of the table as the server knows it, with its schema when it has one
     */
    protected async readTableIndexes(tableName: string): Promise<Map<string, IIndex>> {
        const parts = this.db.getQuoter().getTableNameParts(tableName);
        const rows = await this.db.createCommand(INDEXES_SQL, {
            ':schemaName': parts.schemaName ?? null,
            ':tableName': parts.name,
        }).queryAll();
        const indexes = new Map<string, IIndex>();

        for (const row of rows) {
            const info = this.inLowerCase(row);
            const name = info.name ?? '';
            const index = indexes.get(name) ?? {
                name,
                columnNames: [],
                isUnique: isPhpTruthy(info.is_unique),
                isPrimaryKey: isPhpTruthy(info.is_primary_key),
            };

            index.columnNames.push(info.column_name ?? '');
            indexes.set(name, index);
        }

        return indexes;
    }

    /**
     * Read the schema of a table from the server.
     *
     * @param name the name of the table as the server knows it, with its schema when it has one
     * @returns `null` when the table does not exist
     */
    protected async readTableSchema(name: string): Promise<TableSchema | null> {
        const parts = this.db.getQuoter().getTableNameParts(name);
        const table = new TableSchema(parts.name, parts.schemaName ?? '');
        const hasColumns = await this.readColumns(table);

        if (hasColumns === true) {
            table.indexes(await this.getTableIndexes(name));
        }

        return hasColumns === true ? table : null;
    }

    /**
     * A row of the server with its keys in lower case and its values in strings.
     */
    private inLowerCase(row: Record<string, unknown>): Record<string, string | null> {
        return Object.fromEntries(Object.entries(row).map(([name, value]) => [name.toLowerCase(), value === null ? null : String(value)]));
    }
}
