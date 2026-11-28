/**
 * @copyright 2010-2026 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import type { Connection } from '../src/connection';
import { Param } from '../src/expression';
import { DataType } from '../src/query.enums';
import { LogicError, QueryError } from '../src/query.errors';
import { dbDescribe, testConnection } from './support/database-helper';
import { fixture } from './support/fixture-helper';

interface IMeasuredCall {
    output?: unknown;
    error?: { class: string; message: string };
}

type IMeasured = Record<string, IMeasuredCall>;

const TABLE = '{{%nodeQueryProbe}}';

const INSERT = `INSERT INTO ${TABLE} ([[name]], [[level]], [[note]]) VALUES (:name, :level, :note)`;

const SELECT = `SELECT [[name]], [[level]], [[note]] FROM ${TABLE}`;

/**
 * The rows as PDO gives them to the PHP: every value that is not `null` in a string. The port gives a number for a
 * number (rule 8 of the specification).
 */
function inStrings(rows: Array<Record<string, unknown>>): Array<Record<string, string | null>> {
    return rows.map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value === null ? null : String(value)])));
}

/**
 * The SQL an error was raised for: the last line of its message.
 */
function executedSql(message: string): string {
    return message.slice(message.lastIndexOf('The SQL being executed was: '));
}

/**
 * The commands against the PHP, on a real database: `php-command.json` holds what the same statements gave with
 * yiisoft/db-mysql 2.0.0 on the same table. The table is dropped and created before each case.
 */
dbDescribe('commands', () => {
    let measured: IMeasured;
    let connection: Connection;

    beforeAll(async () => {
        measured = await fixture<IMeasured>('php-command.json');
        connection = testConnection();
    });

    beforeEach(async () => {
        await connection.createCommand(`DROP TABLE IF EXISTS ${TABLE}`).execute();
        await connection.createCommand(`CREATE TABLE ${TABLE} ([[id]] INT NOT NULL AUTO_INCREMENT PRIMARY KEY, [[name]] VARCHAR(64) NOT NULL, [[level]] INT NULL, [[note]] VARCHAR(64) NULL)`).execute();
        await connection.createCommand(INSERT, { ':name': 'a', ':level': 1, ':note': null }).execute();
        await connection.createCommand(INSERT, { name: 'it\'s "b" \\ :name', level: 2, note: 'n' }).execute();
    });

    afterAll(async () => {
        await connection.createCommand(`DROP TABLE IF EXISTS ${TABLE}`).execute();
        await connection.close();
    });

    it('inserts a row and gives the identifier it has generated', async () => {
        expect(connection.getLastInsertId()).toBe(measured.lastInsertId.output);

        const count = await connection.createCommand(INSERT, { ':name': 'c', ':level': 3, ':note': null }).execute();

        expect(count).toBe(measured.insertFirst.output);
        expect(connection.getLastInsertId()).toBe('3');
    });

    it('quotes the names of its SQL, and writes its parameters in the raw SQL', () => {
        const command = connection.createCommand(INSERT, { ':name': 'it\'s', ':level': 2, ':note': null });

        expect(command.getSql()).toBe(measured.sql.output);
        expect(command.getRawSql()).toBe(measured.rawSql.output);
        expect(command.getRawSql()).toBe(command.getRawSql());
    });

    it('binds a value with the type of what it is', () => {
        const command = connection.createCommand(INSERT, { ':name': 'a', ':level': 1, ':note': null, ':flag': true, ':ratio': 1.5 });

        expect(command.getParams()).toEqual(measured.params.output);
        command.bindValues({ ':typed': new Param('5', DataType.INTEGER) });
        expect(Object.fromEntries(Object.entries(command.getParams(false)).map(([name, param]) => [name, (param as Param).type]))).toEqual(measured.paramTypes.output);
        expect(command.bindValue(':bytes', Buffer.from('x')).getParams(false)[':bytes']).toEqual(new Param(Buffer.from('x'), DataType.LOB));
    });

    it('reads all the rows, with a number for a number', async () => {
        const rows = await connection.createCommand(`${SELECT} ORDER BY [[id]]`).queryAll();

        expect(rows).toEqual([
            { name: 'a', level: 1, note: null },
            { name: 'it\'s "b" \\ :name', level: 2, note: 'n' },
        ]);
        expect(inStrings(rows)).toEqual(measured.queryAll.output);
        expect(await connection.createCommand(`${SELECT} WHERE [[level]] = 9`).queryAll()).toEqual(measured.queryAllNone.output);
    });

    it('reads one row, null when there is none', async () => {
        const row = await connection.createCommand(`${SELECT} WHERE [[level]] = :level`, { ':level': 2 }).queryOne();

        expect(inStrings([row as Record<string, unknown>])).toEqual([measured.queryOne.output]);
        expect(await connection.createCommand(`${SELECT} WHERE [[level]] = :level`, { ':level': 9 }).queryOne()).toBe(measured.queryOneNone.output);
    });

    it('reads the first column of the rows', async () => {
        expect(await connection.createCommand(`${SELECT} ORDER BY [[id]]`).queryColumn()).toEqual(measured.queryColumn.output);
        expect(await connection.createCommand(`${SELECT} WHERE [[level]] = 9`).queryColumn()).toEqual(measured.queryColumnNone.output);
    });

    it('reads a scalar: null for a NULL column, false without a row', async () => {
        const name = `SELECT [[name]] FROM ${TABLE}`;

        expect(await connection.createCommand(`${name} WHERE [[level]] = :level`, { ':level': 1 }).queryScalar()).toBe(measured.queryScalar.output);
        expect(await connection.createCommand(`SELECT [[note]] FROM ${TABLE} WHERE [[level]] = 1`).queryScalar()).toBe(measured.queryScalarNull.output);
        expect(await connection.createCommand(`${name} WHERE [[level]] = 9`).queryScalar()).toBe(measured.queryScalarNone.output);
    });

    it('gives a name its value wherever the SQL holds it, and leaves it in a literal', async () => {
        const repeated = connection.createCommand(`${SELECT} WHERE [[level]] = :v OR [[id]] = :v ORDER BY [[id]]`, { ':v': 1 });
        const literal = connection.createCommand('SELECT \':v\' AS [[a]], :v AS [[b]]', { ':v': 'x' });

        expect(await repeated.queryColumn()).toEqual(measured.repeated.output);
        expect(await literal.queryOne()).toEqual(measured.inLiteral.output);
    });

    it('takes the values of a SQL written with ? in a list', async () => {
        const row = await connection.createCommand(`${SELECT} WHERE [[level]] = ? AND [[name]] = ?`, [1, 'a']).queryOne();

        expect(row).toEqual({ name: 'a', level: 1, note: null });
    });

    it('binds a boolean as 1 and 0', async () => {
        const row = await connection.createCommand('SELECT :t AS [[t]], :f AS [[f]]', { ':t': true, ':f': false }).queryOne();

        expect(inStrings([row as Record<string, unknown>])).toEqual([measured.boolean.output]);
    });

    it('counts the rows a statement changes, the rows a SELECT gives, nothing without a SQL', async () => {
        const same = connection.createCommand(`UPDATE ${TABLE} SET [[level]] = 1 WHERE [[name]] = :name`, { ':name': 'a' });

        expect(await connection.createCommand(SELECT).execute()).toBe(measured.executeSelect.output);
        expect(await connection.createCommand('').execute()).toBe(measured.executeEmpty.output);
        expect(await same.execute()).toBe(measured.updateSame.output);
        expect(await connection.createCommand(`UPDATE ${TABLE} SET [[level]] = [[level]] + 10`).execute()).toBe(measured.updateChanged.output);
    });

    it('deletes the rows a condition gives', async () => {
        const [sql, rawSql, count] = measured.deleteSql.output as [string, string, number];

        await connection.createCommand(`UPDATE ${TABLE} SET [[level]] = [[level]] + 10`).execute();

        const command = connection.createCommand().delete(TABLE, { name: 'a', level: 11 });

        expect(command.getSql()).toBe(sql);
        expect(command.getRawSql()).toBe(rawSql);
        expect(await command.execute()).toBe(count);
        expect(connection.createCommand().delete(TABLE).getSql()).toBe(measured.deleteAllSql.output);
        expect(await connection.createCommand(SELECT).queryAll()).toHaveLength(1);
    });

    it('refuses a parameter the SQL does not hold, with the SQL that was run', async () => {
        const command = connection.createCommand(`${SELECT} WHERE [[level]] = :level`, { ':level': 11, ':other': 1 });
        const php = (measured.unusedParam.error as { message: string }).message;

        await expect(command.queryOne()).rejects.toThrow(QueryError);
        await expect(command.queryOne()).rejects.toThrow('Invalid parameter number: number of bound variables does not match number of tokens');
        await expect(command.queryOne()).rejects.toThrow(executedSql(php));
    });

    it('raises the error of the server with the SQL that was run', async () => {
        const missing = connection.createCommand(`${SELECT} WHERE [[level]] = :level`);
        const duplicate = connection.createCommand(`INSERT INTO ${TABLE} ([[id]], [[name]]) VALUES (1, :name)`, { ':name': 'dup' });

        await expect(missing.queryOne()).rejects.toThrow(executedSql((measured.missingParam.error as { message: string }).message));
        await expect(connection.createCommand('SELEC 1').queryOne()).rejects.toThrow(executedSql((measured.syntaxError.error as { message: string }).message));
        await expect(duplicate.execute()).rejects.toThrow(QueryError);
        await expect(duplicate.execute()).rejects.toThrow(executedSql((measured.duplicate.error as { message: string }).message));
        await expect(duplicate.execute()).rejects.toThrow('Duplicate entry');
    });

    it('opens at its first statement, and closes', async () => {
        const other = testConnection();

        expect(other.isActive()).toBe(false);
        expect(() => other.getLastInsertId()).toThrow(LogicError);
        expect(await other.createCommand('SELECT 1 AS [[one]]').queryScalar()).toBe(1);
        expect(other.isActive()).toBe(true);
        await other.close();
        expect(other.isActive()).toBe(false);
    });
});
