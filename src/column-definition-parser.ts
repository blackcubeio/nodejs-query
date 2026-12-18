/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { PHP_ASCII_SPACE, phpInteger, phpTrim } from '@blackcube/nodejs-php-compat';
import type { IColumnInfo } from './query.interfaces';

/**
 * The type of a definition, what it holds between parentheses, and the spaces after: `decimal(10,2) unsigned`.
 */
const DEFINITION_PATTERN = new RegExp(`^(\\w*)(?:\\(((?:'[^']*'|[^)])+)\\))?${PHP_ASCII_SPACE}*`);

/**
 * A value of an `ENUM`, between apostrophes, an apostrophe of the value doubled.
 */
const ENUM_VALUE_PATTERN = /'((?:''|[^'])*)'/g;

const UNSIGNED_PATTERN = new RegExp(`${PHP_ASCII_SPACE}*\\bUNSIGNED\\b`, 'i');

/**
 * What a definition tells of a column, with the type the server calls it.
 */
export interface IColumnDefinition extends IColumnInfo {
    /** In lower case: `int`, `varchar`, `enum`. */
    type: string;
}

/**
 * Reads the definition of a column as the server gives it (`COLUMN_TYPE`): `int(10) unsigned`, `decimal(10,2)`,
 * `enum('draft','published')` — the port of `Yiisoft\Db\Syntax\ColumnDefinitionParser`, for what such a definition
 * holds: a type, a size and a scale or the values of an `ENUM`, `unsigned`, and what follows. The clauses of a
 * definition written by hand (`DEFAULT`, `COMMENT`, `CHECK`, `COLLATE`, `NOT NULL`) are not read: the server tells
 * them apart from the definition.
 */
export class ColumnDefinitionParser {
    parse(definition: string): IColumnDefinition {
        const matches = DEFINITION_PATTERN.exec(definition) as RegExpExecArray;
        const type = matches[1].toLowerCase();
        const inner = matches[2] ?? '';
        let info: IColumnDefinition = { type };

        if (inner !== '') {
            info = { ...info, ...(type === 'enum' ? this.enumInfo(inner) : this.sizeInfo(inner)) };
        }

        return { ...this.extraInfo(definition.slice(matches[0].length)), ...info };
    }

    /**
     * The values of an `ENUM`: `'draft','it''s'` → `draft`, `it's`.
     */
    protected enumInfo(values: string): Pick<IColumnInfo, 'values'> {
        return { values: Array.from(values.matchAll(ENUM_VALUE_PATTERN), (matches) => matches[1].split('\'\'').join('\'')) };
    }

    /**
     * What follows the type: `unsigned`, and the rest as it is (`zerofill`).
     */
    protected extraInfo(extra: string): Pick<IColumnInfo, 'extra' | 'unsigned'> {
        const info: Pick<IColumnInfo, 'extra' | 'unsigned'> = {};

        if (extra !== '' && extra !== '0') {
            const rest = phpTrim(extra.replace(UNSIGNED_PATTERN, ''));

            if (UNSIGNED_PATTERN.test(extra) === true) {
                info.unsigned = true;
            }

            if (rest !== '' && rest !== '0') {
                info.extra = rest;
            }
        }

        return info;
    }

    /**
     * A size, and a scale when there is one: `10,2` → 10 and 2.
     */
    protected sizeInfo(size: string): Pick<IColumnInfo, 'scale' | 'size'> {
        const values = size.split(',');
        const info: Pick<IColumnInfo, 'scale' | 'size'> = { size: Number(phpInteger(values[0])) };

        if (values[1] !== undefined) {
            info.scale = Number(phpInteger(values[1]));
        }

        return info;
    }
}
