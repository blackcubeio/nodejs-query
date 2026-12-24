/**
 * @copyright 2010-2027 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { Connection } from '../src/connection';
import { QueryError } from '../src/query.errors';
import { dbDescribe } from './support/database-helper';

const SESSION = 'SELECT @@session.time_zone AS [[zone]], TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS [[offset]]';

dbDescribe('the opening of the connection', () => {
    it('is one for the statements sent together', async () => {
        const connection = new Connection({ url: process.env.DB_URL as string });
        const read = async (): Promise<unknown> => await connection.createCommand('SELECT CONNECTION_ID()').queryScalar();
        const first = await Promise.all([read(), read(), read()]);

        await connection.close();
        const second = await Promise.all([read(), read()]);

        await connection.close();
        expect(new Set(first).size).toBe(1);
        expect(new Set(second).size).toBe(1);
        expect(second[0]).not.toBe(first[0]);
    });

    it('is tried again after a failure, which every statement sent together receives', async () => {
        const connection = new Connection({ url: 'mysql://nobody:nothing@127.0.0.1:1/none' });
        const given = await Promise.allSettled([connection.open(), connection.open()]);

        expect(given.map((result) => result.status === 'rejected' && result.reason instanceof QueryError)).toEqual([true, true]);
        await expect(connection.open()).rejects.toThrow(QueryError);
    });
});

/**
 * The time zone of the session: the one of the options, set each time the connection opens.
 */
dbDescribe('the time zone of the session', () => {
    let connection: Connection;

    function connect(timezone?: string): void {
        connection = new Connection({ url: process.env.DB_URL as string, timezone });
    }

    afterEach(async () => {
        await connection.close();
    });

    it('is the one of the server without the option', async () => {
        connect();

        expect(await connection.createCommand('SELECT @@session.time_zone = @@global.time_zone').queryScalar()).toBe(1);
    });

    it.each([
        ['+00:00', 0],
        ['-05:30', -330],
        ['Asia/Tokyo', 540],
    ])('is %s when the option gives it', async (timezone, offset) => {
        connect(timezone);

        expect(await connection.createCommand(SESSION).queryOne()).toEqual({ zone: timezone, offset });
    });

    it('is set again when the connection opens again', async () => {
        connect('Asia/Tokyo');

        await connection.createCommand(SESSION).queryOne();
        await connection.close();

        expect(await connection.createCommand(SESSION).queryOne()).toEqual({ zone: 'Asia/Tokyo', offset: 540 });
    });

    it('is refused when the server does not know it', async () => {
        connect('Nowhere/City');

        await expect(connection.open()).rejects.toThrow(QueryError);
        await expect(connection.open()).rejects.toThrow('Unknown or incorrect time zone');
        expect(connection.isActive()).toBe(false);
    });
});
