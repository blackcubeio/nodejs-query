/**
 * @copyright 2010-2027 Blackcube - Philippe Gaultier
 * @license https://www.blackcube.io/license
 * @link https://www.blackcube.io
 */

import { Connection } from '../src/connection';
import { QueryError } from '../src/query.errors';
import { closeByServer, dbDescribe } from './support/database-helper';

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
 * A connection the server has closed — an idle one, a restart: it opens again at the next statement.
 */
dbDescribe('a connection the server has closed', () => {
    let connection: Connection;

    async function connectionId(): Promise<unknown> {
        return await connection.createCommand('SELECT CONNECTION_ID()').queryScalar();
    }

    beforeEach(() => {
        connection = new Connection({ url: process.env.DB_URL as string, timezone: 'Asia/Tokyo' });
    });

    afterEach(async () => {
        await connection.close();
    });

    it('opens again at the next statement', async () => {
        const first = await connectionId();

        await closeByServer(connection);

        expect(connection.isActive()).toBe(false);
        expect(await connectionId()).not.toBe(first);
        expect(connection.isActive()).toBe(true);
    });

    it('opens again after the server has closed it for its inactivity', async () => {
        const first = await connectionId();

        await connection.createCommand('SET SESSION wait_timeout = 1').execute();
        await new Promise((resolve) => setTimeout(resolve, 2500));

        expect(await connectionId()).not.toBe(first);
    });

    it('opens again for the statements sent together', async () => {
        await connectionId();
        await closeByServer(connection);

        expect(new Set(await Promise.all([connectionId(), connectionId(), connectionId()])).size).toBe(1);
    });

    it('has the time zone of the options again', async () => {
        await connectionId();
        await closeByServer(connection);

        expect(await connection.createCommand(SESSION).queryOne()).toEqual({ zone: 'Asia/Tokyo', offset: 540 });
    });

    it('opens again more than once', async () => {
        const first = await connectionId();

        await closeByServer(connection);
        const second = await connectionId();

        await closeByServer(connection);
        const third = await connectionId();

        expect(new Set([first, second, third]).size).toBe(3);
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
