/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import {
    BigIntColumn,
    BinaryColumn,
    BitColumn,
    BooleanColumn,
    DateTimeColumn,
    DoubleColumn,
    EnumColumn,
    IntegerColumn,
    JsonColumn,
    StringColumn,
} from './column';
import type { AbstractColumn } from './column';
import { ColumnDefinitionParser } from './column-definition-parser';
import { Expression } from './expression';
import { ColumnType } from './query.enums';
import type { IColumnInfo } from './query.interfaces';

/**
 * A class of columns.
 */
export type IColumnConstructor = new (type: ColumnType | null, info: IColumnInfo) => AbstractColumn;

/**
 * The types whose default value can be `CURRENT_TIMESTAMP`.
 */
const DATE_TYPES: ColumnType[] = [ColumnType.TIMESTAMP, ColumnType.DATETIME, ColumnType.DATE, ColumnType.TIME];

/**
 * The types whose default value is a text even when it starts with a parenthesis.
 */
const TEXT_TYPES: ColumnType[] = [ColumnType.CHAR, ColumnType.STRING, ColumnType.TEXT, ColumnType.BINARY];

/**
 * Creates the columns of MySQL and MariaDB: the abstract type of what the server calls a type, the class of a column
 * of that type, and its default value converted — the port of `Yiisoft\Db\Mysql\Column\ColumnFactory` and of
 * `Yiisoft\Db\Schema\Column\AbstractColumnFactory`.
 *
 *     factory.fromDefinition('int(10) unsigned', { name: 'level', defaultValueRaw: '5' });
 */
export class ColumnFactory {
    /**
     * The abstract type of every type of the server; a type that is not here is a `STRING`.
     */
    protected static readonly TYPE_MAP: ReadonlyMap<string, ColumnType> = new Map([
        ['bit', ColumnType.BIT],
        ['tinyint', ColumnType.TINYINT],
        ['smallint', ColumnType.SMALLINT],
        ['mediumint', ColumnType.INTEGER],
        ['int', ColumnType.INTEGER],
        ['integer', ColumnType.INTEGER],
        ['bigint', ColumnType.BIGINT],
        ['float', ColumnType.FLOAT],
        ['real', ColumnType.FLOAT],
        ['double', ColumnType.DOUBLE],
        ['decimal', ColumnType.DECIMAL],
        ['numeric', ColumnType.DECIMAL],
        ['char', ColumnType.CHAR],
        ['varchar', ColumnType.STRING],
        ['enum', ColumnType.STRING],
        ['tinytext', ColumnType.TEXT],
        ['mediumtext', ColumnType.TEXT],
        ['longtext', ColumnType.TEXT],
        ['text', ColumnType.TEXT],
        ['binary', ColumnType.BINARY],
        ['varbinary', ColumnType.BINARY],
        ['blob', ColumnType.BINARY],
        ['tinyblob', ColumnType.BINARY],
        ['mediumblob', ColumnType.BINARY],
        ['longblob', ColumnType.BINARY],
        ['year', ColumnType.SMALLINT],
        ['timestamp', ColumnType.TIMESTAMP],
        ['datetime', ColumnType.DATETIME],
        ['time', ColumnType.TIME],
        ['date', ColumnType.DATE],
        ['json', ColumnType.JSON],
    ]);

    /**
     * The class of the columns of every abstract type; a type that is not here has a `StringColumn`.
     */
    protected static readonly CLASS_MAP: ReadonlyMap<ColumnType, IColumnConstructor> = new Map<ColumnType, IColumnConstructor>([
        [ColumnType.BOOLEAN, BooleanColumn],
        [ColumnType.BIT, BitColumn],
        [ColumnType.TINYINT, IntegerColumn],
        [ColumnType.SMALLINT, IntegerColumn],
        [ColumnType.INTEGER, IntegerColumn],
        [ColumnType.BIGINT, IntegerColumn],
        [ColumnType.FLOAT, DoubleColumn],
        [ColumnType.DOUBLE, DoubleColumn],
        [ColumnType.BINARY, BinaryColumn],
        [ColumnType.TIMESTAMP, DateTimeColumn],
        [ColumnType.DATETIME, DateTimeColumn],
        [ColumnType.DATETIMETZ, DateTimeColumn],
        [ColumnType.TIME, DateTimeColumn],
        [ColumnType.TIMETZ, DateTimeColumn],
        [ColumnType.DATE, DateTimeColumn],
        [ColumnType.JSON, JsonColumn],
        [ColumnType.ENUM, EnumColumn],
    ]);

    /**
     * A column from the type the server calls it.
     *
     * @param dbType in lower case: `int`, `varchar`
     */
    fromDbType(dbType: string, info: IColumnInfo = {}): AbstractColumn {
        const columnInfo: IColumnInfo = { ...info, dbType };

        return this.fromType(this.getType(dbType, columnInfo), columnInfo);
    }

    /**
     * A column from its definition as the server gives it: `int(10) unsigned`. What the definition tells comes over
     * what `info` holds.
     */
    fromDefinition(definition: string, info: IColumnInfo = {}): AbstractColumn {
        const { type, ...definitionInfo } = this.columnDefinitionParser().parse(definition);
        const columnInfo: IColumnInfo = { ...info };

        if (info.extra !== undefined && info.extra !== null && definitionInfo.extra !== undefined && definitionInfo.extra !== null) {
            columnInfo.extra = `${definitionInfo.extra} ${info.extra}`;
            delete definitionInfo.extra;
        }

        return this.fromDbType(type, { ...columnInfo, ...definitionInfo });
    }

    /**
     * A column from its abstract type, with its default value when `info` holds the raw one.
     */
    fromType(type: ColumnType, info: IColumnInfo = {}): AbstractColumn {
        const columnClass = this.getColumnClass(type, info);
        const column = new columnClass(type, info);

        if (info.defaultValueRaw !== undefined) {
            column.defaultValue(this.normalizeDefaultValue(info.defaultValueRaw, column));
        }

        return column;
    }

    protected columnDefinitionParser(): ColumnDefinitionParser {
        return new ColumnDefinitionParser();
    }

    /**
     * The class of the columns of an abstract type. An unsigned `BIGINT` goes beyond the integers of the PHP: it has
     * the column that reads strings.
     */
    protected getColumnClass(type: ColumnType, info: IColumnInfo): IColumnConstructor {
        const classMap = (this.constructor as typeof ColumnFactory).CLASS_MAP;

        return type === ColumnType.BIGINT && info.unsigned === true ? BigIntColumn : classMap.get(type) ?? StringColumn;
    }

    /**
     * The abstract type of a type of the server. A `BIT(1)` is a boolean; a type with values is an `ENUM`.
     */
    protected getType(dbType: string, info: IColumnInfo): ColumnType {
        let type = (this.constructor as typeof ColumnFactory).TYPE_MAP.get(dbType) ?? ColumnType.STRING;

        if (dbType === 'bit' && info.size === 1) {
            type = ColumnType.BOOLEAN;
        } else if (info.values !== undefined) {
            type = ColumnType.ENUM;
        }

        return type;
    }

    /**
     * The default value of a column from what the server writes for it. A primary key and a computed column have
     * none.
     */
    protected normalizeDefaultValue(defaultValue: string | null, column: AbstractColumn): unknown {
        const hasNone = defaultValue === null || column.isPrimaryKey() === true || column.isComputed() === true;

        return hasNone === true ? null : this.normalizeNotNullDefaultValue(defaultValue as string, column);
    }

    /**
     * A default value converted as a value read from the column, or an expression when the server computes it:
     * `CURRENT_TIMESTAMP`, a default between parentheses, the default of a column that has an extra.
     */
    protected normalizeNotNullDefaultValue(defaultValue: string, column: AbstractColumn): unknown {
        const type = column.getType();
        const extra = column.getExtra() ?? '';
        const currentTimestamp = DATE_TYPES.includes(type) === true ? /^current_timestamp(?:\((\d*)\))?$/i.exec(defaultValue) : null;
        let normalized: unknown;

        if (defaultValue === '') {
            normalized = column.phpTypecast(defaultValue);
        } else if (currentTimestamp !== null) {
            const precision = currentTimestamp[1] ?? '';

            normalized = new Expression(`CURRENT_TIMESTAMP${precision !== '' && precision !== '0' ? `(${precision})` : ''}`);
        } else if ((extra !== '' && extra !== '0') || (defaultValue.charAt(0) === '(' && TEXT_TYPES.includes(type) === false)) {
            normalized = new Expression(defaultValue);
        } else if (defaultValue.charAt(0) === '\'' && defaultValue.slice(-1) === '\'') {
            normalized = column.phpTypecast(defaultValue.slice(1, -1).split('\'\'').join('\''));
        } else if (defaultValue.startsWith('b\'') === true && (type === ColumnType.BOOLEAN || type === ColumnType.BIT)) {
            const bits = defaultValue.slice(2, -1).replace(/[^01]/g, '');
            const integer = bits === '' ? 0n : BigInt(`0b${bits}`);

            normalized = column.phpTypecast(Number.isSafeInteger(Number(integer)) === true ? Number(integer) : integer.toString());
        } else {
            normalized = column.phpTypecast(defaultValue);
        }

        return normalized;
    }
}
