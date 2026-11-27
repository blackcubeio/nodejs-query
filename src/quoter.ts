/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { isExpression } from './is-expression';
import { InvalidArgumentError } from './query.errors';
import type { IExpression, ITableNameParts } from './query.interfaces';

/**
 * What MySQL and MariaDB put around a table or a column name.
 */
const QUOTE_CHARACTER = '`';

/**
 * What the `\s` of a PHP pattern with the `u` modifier matches. The `\s` of JavaScript differs: it takes U+FEFF and
 * leaves U+0085 and U+180E.
 */
const SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u180e\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';

/**
 * A name as `cleanUpTableNames` takes it: between quotes or `{{ }}`, between parentheses, or bare. A dot of the PHP
 * pattern stops at a line feed alone, hence `[^\n]`.
 */
const QUOTED_NAME = '(?:[\'"`\\[]|\\{\\{)[^\\n]*?(?:[\'"`\\]]|\\}\\})';

/**
 * A table followed by its alias: `user u`, `user AS u`, `{{%user}} u`, `(SELECT 1) t` — the pattern of
 * `Quoter::cleanUpTableNames()`.
 */
const TABLE_ALIAS_PATTERN = new RegExp(
    `^${SPACE}*(${QUOTED_NAME}|\\([^\\n]*?\\)|[^\\n]*?)(?:${SPACE}+(?:as${SPACE}+)?(${QUOTED_NAME}|[^\\n]*?))?${SPACE}*$`,
    'iu',
);

/**
 * What `quoteValue` escapes, as the MySQL quoter of the PHP does.
 */
const ESCAPED_CHARACTERS: Record<string, string> = {
    '\\': '\\\\',
    '\x00': '\\0',
    '\n': '\\n',
    '\r': '\\r',
    '\'': '\\\'',
    '"': '\\"',
    '\x1a': '\\Z',
};

/**
 * Quotes the table and column names for MySQL and MariaDB — the port of `Yiisoft\Db\Schema\Quoter` and of
 * `Yiisoft\Db\Mysql\Quoter`.
 *
 * A SQL is written with the names in the notation of Yii: `{{table}}` for a table, `{{%table}}` for a table that takes
 * the prefix of the connection, `[[column]]` for a column. `quoteSql` turns the notation into quoted names.
 */
export class Quoter {
    private tablePrefix: string;

    constructor(tablePrefix = '') {
        this.tablePrefix = tablePrefix;
    }

    /**
     * The tables of a `from()` by alias, every name in the `{{ }}` notation. A table given in a list carries its
     * alias in its name (`user u`, `user AS u`) or is its own alias; a table given by key has its key as alias. An
     * expression needs a key.
     */
    cleanUpTableNames(tableNames: Array<string | IExpression> | Record<string, string | IExpression>): Map<string, string | IExpression> {
        const cleanedUpTableNames = new Map<string, string | IExpression>();
        const entries: Array<[string | null, unknown]> = Array.isArray(tableNames) === true
            ? (tableNames as unknown[]).map((tableName) => [null, tableName])
            : Object.entries(tableNames);

        for (const entry of entries) {
            let [alias, tableName] = entry;

            if (typeof tableName === 'string' && alias === null) {
                const matches = TABLE_ALIAS_PATTERN.exec(tableName);
                if (matches !== null && matches[2] !== undefined) {
                    tableName = matches[1];
                    alias = matches[2];
                } else if (matches !== null) {
                    tableName = matches[1];
                    alias = matches[1];
                }
            }

            if (alias === null) {
                throw new InvalidArgumentError('To use Expression in from() method, pass it in array format with alias.');
            }

            if (typeof tableName === 'string') {
                cleanedUpTableNames.set(this.ensureNameQuoted(alias), this.ensureNameQuoted(tableName));
            } else if (isExpression(tableName) === true) {
                cleanedUpTableNames.set(this.ensureNameQuoted(alias), tableName);
            } else {
                throw new InvalidArgumentError('Use ExpressionInterface without cast to string as object of tableName');
            }
        }

        return cleanedUpTableNames;
    }

    /**
     * The name of a table as the server knows it: `{{%user}}` → `<prefix>user`.
     */
    getRawTableName(name: string): string {
        let rawName = name;

        if (name.includes('{{') === true) {
            rawName = name.replace(/\{\{([^\n]*?)\}\}/g, '$1').split('%').join(this.tablePrefix);
        }

        return rawName;
    }

    /**
     * The schema and the name of a table, unquoted: the last two parts of a dotted name.
     */
    getTableNameParts(name: string): ITableNameParts {
        const parts = name.split('.').slice(-2).reverse().map((part) => this.unquoteSimpleTableName(part));

        return parts.length === 1 ? { name: parts[0] } : { schemaName: parts[1], name: parts[0] };
    }

    /**
     * A name in the `{{ }}` notation, its quotes and brackets removed. An empty name, `0` and a name that already
     * starts with `{{` come back as they are.
     */
    ensureNameQuoted(name: string): string {
        const unquoted = name.replace(/['"`[\]]/g, '');

        return unquoted === '' || unquoted === '0' || unquoted.startsWith('{{') === true ? unquoted : `{{${unquoted}}}`;
    }

    /**
     * The bare name of a column: without its table, without its `[[ ]]`.
     */
    ensureColumnName(name: string): string {
        const position = name.lastIndexOf('.');
        const columnName = position === -1 ? name : name.slice(position + 1);

        return columnName.replace(/^\[\[([\w\- ]+)\]\](?=\n?$)/, '$1');
    }

    /**
     * A column name, quoted: `title` → `` `title` ``, `user.title` → `` `user`.`title` ``. A name with a parenthesis
     * or `[[` comes back as it is; a column part with `{{` comes back alone.
     */
    quoteColumnName(name: string): string {
        let quoted = name;

        if (name.includes('(') === false && name.includes('[[') === false) {
            const position = name.lastIndexOf('.');
            const prefix = position === -1 ? '' : `${this.quoteTableName(name.slice(0, position))}.`;
            const columnName = position === -1 ? name : name.slice(position + 1);

            quoted = columnName.includes('{{') === true ? columnName : `${prefix}${this.quoteSimpleColumnName(columnName)}`;
        }

        return quoted;
    }

    /**
     * A column name without table, quoted. An empty name, `*` and a name already quoted come back as they are.
     */
    quoteSimpleColumnName(name: string): string {
        const isQuoted = name === '' || name === '*' || name.charAt(0) === QUOTE_CHARACTER;

        return isQuoted === true ? name : `${QUOTE_CHARACTER}${name}${QUOTE_CHARACTER}`;
    }

    /**
     * A table name without schema, quoted. A name already quoted comes back as it is.
     */
    quoteSimpleTableName(name: string): string {
        return name.charAt(0) === QUOTE_CHARACTER ? name : `${QUOTE_CHARACTER}${name}${QUOTE_CHARACTER}`;
    }

    /**
     * A SQL with its names quoted: every `{{table}}` and `[[column]]` replaced, `%` standing for the table prefix.
     */
    quoteSql(sql: string): string {
        return sql.replace(
            /\{\{(%?[\w\-. ]+)%?\}\}|\[\[([\w\-. ]+)\]\]/g,
            (match: string, tableName: string | undefined, columnName: string | undefined) => {
                return columnName !== undefined
                    ? this.quoteSimpleColumnName(columnName)
                    : this.quoteSimpleTableName(tableName ?? '').split('%').join(this.tablePrefix);
            },
        );
    }

    /**
     * A table name, quoted: `user` → `` `user` ``, `db.user` → `` `db`.`user` ``. A name that starts with a
     * parenthesis or carries `{{` comes back as it is.
     */
    quoteTableName(name: string): string {
        let quoted = name;

        if (name.charAt(0) !== '(' && name.includes('{{') === false) {
            if (name.includes('.') === false) {
                quoted = this.quoteSimpleTableName(name);
            } else {
                const parts = this.getTableNameParts(name);
                const names = parts.schemaName === undefined ? [parts.name] : [parts.schemaName, parts.name];

                quoted = names.map((part) => this.quoteSimpleTableName(part)).join('.');
            }
        }

        return quoted;
    }

    /**
     * A string as a SQL literal, between apostrophes, escaped for MySQL.
     */
    quoteValue(value: string): string {
        const escaped = value.replace(/[\\\x00\n\r'"\x1a]/g, (character) => ESCAPED_CHARACTERS[character]);

        return `'${escaped}'`;
    }

    setTablePrefix(value: string): void {
        this.tablePrefix = value;
    }

    /**
     * A table name without its quotes.
     */
    unquoteSimpleTableName(name: string): string {
        return name.charAt(0) !== QUOTE_CHARACTER ? name : name.slice(1, -1);
    }
}
