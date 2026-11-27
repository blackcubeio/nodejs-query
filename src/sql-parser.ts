/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { IPlaceholder } from './query.interfaces';

/**
 * The inside of a quoted string, up to its closing quote: anything but the quote and the backslash, or a backslash
 * with the character it escapes. The dot of the PHP pattern stops at a line feed, hence `[^\n]`.
 */
const QUOTED: Record<string, RegExp> = {
    '\'': /(?:[^'\\]+|\\[^\n])*/y,
    '"': /(?:[^"\\]+|\\[^\n])*/y,
    '`': /(?:[^`\\]+|\\[^\n])*/y,
};

/**
 * Reads a SQL for its `:name` placeholders, the ones in a quoted string or in a comment left aside — the port of
 * `Yiisoft\Db\Mysql\SqlParser`.
 *
 * Where the PHP parser never comes back from a comment that is not closed, this one ends its reading there.
 */
export class SqlParser {
    private readonly sql: string;

    private position = 0;

    constructor(sql: string) {
        this.sql = sql;
    }

    /**
     * The next placeholder from the current position, `null` when there is none left.
     */
    getNextPlaceholder(): IPlaceholder | null {
        let found: IPlaceholder | null = null;
        const length = this.sql.length - 1;

        while (found === null && this.position < length) {
            const position = this.position;
            const character = this.sql.charAt(position);

            this.position += 1;

            if (character === ':') {
                const word = this.parseWord();
                if (word === '') {
                    this.skipChars(':');
                } else {
                    found = { placeholder: `:${word}`, position };
                }
            } else if (QUOTED[character] !== undefined) {
                this.skipQuotedWithEscape(character);
            } else if (character === '-' && this.sql.charAt(this.position) === '-') {
                this.position += 1;
                this.skipToAfterString('\n');
            } else if (character === '/' && this.sql.charAt(this.position) === '*') {
                this.position += 1;
                this.skipToAfterString('*/');
            }
        }

        return found;
    }

    /**
     * The word characters at the current position, read: `\w*`.
     */
    protected parseWord(): string {
        const pattern = /\w*/y;
        pattern.lastIndex = this.position;

        const word = (pattern.exec(this.sql) as RegExpExecArray)[0];
        this.position += word.length;

        return word;
    }

    protected skipChars(character: string): void {
        while (this.sql.charAt(this.position) === character) {
            this.position += 1;
        }
    }

    /**
     * Past the closing quote of a string whose opening quote was just read.
     */
    protected skipQuotedWithEscape(endCharacter: string): void {
        const pattern = QUOTED[endCharacter];
        pattern.lastIndex = this.position;

        const quoted = (pattern.exec(this.sql) as RegExpExecArray)[0];
        this.position += quoted.length + 1;
    }

    /**
     * Past the next occurrence of a string, past the end of the SQL when there is none.
     */
    protected skipToAfterString(string: string): void {
        const found = this.sql.indexOf(string, this.position);

        this.position = found === -1 ? this.sql.length + 1 : found + string.length;
    }
}
