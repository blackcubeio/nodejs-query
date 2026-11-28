/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { AbstractColumn } from './column';
import type { IIndex } from './query.interfaces';

/**
 * What a table schema holds. The parts are kept together because a method has the name of each one, as in the PHP.
 */
interface ITableSchemaParts {
    columns: Map<string, AbstractColumn>;
    indexes: Map<string, IIndex>;
    sequenceName: string | null;
}

/**
 * The schema of a table: its columns, its indexes, its primary key — the port of
 * `Yiisoft\Db\Schema\TableSchema`, for what the models read of it. A `Schema` creates it.
 *
 *     const table = await connection.getTableSchema('{{%contents}}');
 *     table?.getColumnNames();           // ['id', 'name', ...]
 *     table?.getColumn('id')?.getType(); // ColumnType.INTEGER
 */
export class TableSchema {
    private readonly parts: ITableSchemaParts = {
        columns: new Map(),
        indexes: new Map(),
        sequenceName: null,
    };

    /**
     * @param name the name of the table as the server knows it, without its schema
     * @param schemaName the schema of the table, empty for the one of the connection
     */
    constructor(
        private readonly name = '',
        private readonly schemaName = '',
    ) {
    }

    /**
     * Set a column of the table.
     */
    column(name: string, column: AbstractColumn): this {
        this.parts.columns.set(name, column);

        return this;
    }

    /**
     * Set the columns of the table, by name.
     */
    columns(columns: Map<string, AbstractColumn>): this {
        this.parts.columns = new Map(columns);

        return this;
    }

    getColumn(name: string): AbstractColumn | null {
        return this.parts.columns.get(name) ?? null;
    }

    getColumnNames(): string[] {
        return [...this.parts.columns.keys()];
    }

    /**
     * The columns of the table by name, in their order.
     */
    getColumns(): Map<string, AbstractColumn> {
        return this.parts.columns;
    }

    /**
     * The name of the table with its schema when it has one: `db.user`.
     */
    getFullName(): string {
        return this.schemaName === '' ? this.name : `${this.schemaName}.${this.name}`;
    }

    /**
     * The indexes of the table, by name.
     */
    getIndexes(): Map<string, IIndex> {
        return this.parts.indexes;
    }

    getName(): string {
        return this.name;
    }

    /**
     * The columns of the primary key, in the order of its index; the columns the server marks as primary when the
     * table has no such index.
     */
    getPrimaryKey(): string[] {
        const primary = [...this.parts.indexes.values()].find((index) => index.isPrimaryKey === true);

        return primary !== undefined
            ? primary.columnNames
            : this.getColumnNames().filter((name) => this.getColumn(name)?.isPrimaryKey() === true);
    }

    getSchemaName(): string {
        return this.schemaName;
    }

    /**
     * The sequence of the table: an empty string for a primary key the server increments, `null` without one.
     */
    getSequenceName(): string | null {
        return this.parts.sequenceName;
    }

    /**
     * The unique indexes of the table, the primary key among them, by name.
     */
    getUniques(): Map<string, IIndex> {
        return new Map([...this.parts.indexes].filter(([, index]) => index.isUnique === true));
    }

    /**
     * Set the indexes of the table, by name.
     */
    indexes(indexes: Map<string, IIndex>): this {
        this.parts.indexes = new Map(indexes);

        return this;
    }

    sequenceName(sequenceName: string | null): this {
        this.parts.sequenceName = sequenceName;

        return this;
    }
}
