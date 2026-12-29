import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    probeFile,
    SERVER_READY_TIMEOUT_MS,
    uploadToInputDir,
    ensureFileOnServer,
} from './files';

const apiUrl = 'http://localhost:8188';
const file = new File(['x'], 'mod.safetensors', { type: 'application/octet-stream' });

const http = (status: number, json?: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(json),
});

// A route answers with a response, or with an Error to stand for the socket
// being cut under the request.
type Route = () => unknown;

// fetch mock that routes like the server behind the front proxy:
// GET /api/queue -> the wake probe; HEAD /api/view? -> whether the file exists;
// POST /api/upload/image -> the name the upload got.
const makeFetch = (routes: { head?: Route; upload?: Route; queue?: Route } = {}) =>
    vi.fn((url: string, init?: { method?: string; cache?: string }) => {
        const answer = (r: unknown) =>
            r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
        if (init?.method === 'HEAD') {
            return answer(routes.head?.() ?? http(200));
        }
        if (url.includes('/api/upload/image')) {
            return answer(routes.upload?.() ?? http(200, { name: 'uploaded.safetensors' }));
        }
        if (url.includes('/api/queue')) {
            return answer(routes.queue?.() ?? http(200, {}));
        }
        return answer(http(404));
    });

const callsTo = (
    mock: ReturnType<typeof makeFetch>,
    needle: string,
): unknown[][] =>
    mock.mock.calls.filter(([url]) => String(url).includes(needle));

describe('probeFile', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads a 200 as present and a 404 as missing', async () => {
        vi.stubGlobal('fetch', makeFetch({ head: () => http(200) }));
        expect(await probeFile('a.png', apiUrl)).toBe('present');

        vi.stubGlobal('fetch', makeFetch({ head: () => http(404) }));
        expect(await probeFile('a.png', apiUrl)).toBe('missing');
    });

    it('reads a dead server as unknown, never as missing', async () => {
        vi.stubGlobal('fetch', makeFetch({ head: () => new Error('offline') }));
        expect(await probeFile('a.png', apiUrl)).toBe('unknown');

        // A 5xx is the server failing, not the file being absent.
        vi.stubGlobal('fetch', makeFetch({ head: () => http(502) }));
        expect(await probeFile('a.png', apiUrl)).toBe('unknown');
    });
});

describe('ensureFileOnServer', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reuses the filename when the file is still on the server', async () => {
        const fetchMock = makeFetch({ head: () => http(200) });
        vi.stubGlobal('fetch', fetchMock);

        const name = await ensureFileOnServer(
            file,
            'existing.safetensors',
            apiUrl,
        );

        expect(name).toBe('existing.safetensors');
        // only the HEAD check, no upload
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(0);
    });

    it('HEAD existence check bypasses the HTTP cache', async () => {
        const fetchMock = makeFetch({ head: () => http(404) });
        vi.stubGlobal('fetch', fetchMock);

        await ensureFileOnServer(file, 'gone.safetensors', apiUrl);

        // The HEAD request must not be served from, nor update, the browser
        // cache — otherwise a stale 200 outlives server deletion.
        const [, headInit] = callsTo(fetchMock, '/api/view')[0] as [
            string,
            { cache?: string },
        ];
        expect(headInit.cache).toBe('no-store');
    });

    it('uploads when the stored filename is no longer on the server', async () => {
        const fetchMock = makeFetch({ head: () => http(404) });
        vi.stubGlobal('fetch', fetchMock);

        const name = await ensureFileOnServer(file, 'gone.safetensors', apiUrl);

        expect(name).toBe('uploaded.safetensors');
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    });

    it('keeps the stored name while the server is unreachable', async () => {
        const fetchMock = makeFetch({ head: () => new Error('offline') });
        vi.stubGlobal('fetch', fetchMock);

        const name = await ensureFileOnServer(file, 'maybe.there.png', apiUrl);

        // No upload: an unreachable server must not look like a deleted file.
        expect(name).toBe('maybe.there.png');
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(0);
    });

    it('uploads when no filename is stored yet', async () => {
        const fetchMock = makeFetch({ head: () => http(200) });
        vi.stubGlobal('fetch', fetchMock);

        const name = await ensureFileOnServer(file, undefined, apiUrl);

        expect(name).toBe('uploaded.safetensors');
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    });
});

describe('uploadToInputDir', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('asks whether the server is up before it sends the file', async () => {
        const fetchMock = makeFetch();
        vi.stubGlobal('fetch', fetchMock);

        await uploadToInputDir(file, apiUrl);

        // The wake probe is the request that starts a stopped container, so it
        // goes first and the file follows on a server that is answering.
        expect(String(fetchMock.mock.calls[0][0])).toContain('/api/queue');
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    });

    it('does not send the file until a probe that was cut is answered', async () => {
        vi.useFakeTimers();
        let probes = 0;
        const fetchMock = makeFetch({
            queue: () => {
                probes++;
                // The first probe is the one that woke the container, and the
                // churn of the start cuts its socket.
                return probes === 1 ? new Error('NetworkError') : http(200, {});
            },
        });
        vi.stubGlobal('fetch', fetchMock);

        const upload = uploadToInputDir(file, apiUrl);
        await vi.advanceTimersByTimeAsync(SERVER_READY_TIMEOUT_MS);

        expect((await upload).name).toBe('uploaded.safetensors');
        expect(probes).toBe(2);
        // Nothing was sent to a server that was not answering yet.
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    });

    it('sends the file again when the socket dies with the answer unwritten', async () => {
        let sends = 0;
        const fetchMock = makeFetch({
            upload: () => {
                sends++;
                return sends === 1 ? new Error('NetworkError') : http(200, { name: 'uploaded.safetensors' });
            },
        });
        vi.stubGlobal('fetch', fetchMock);

        expect((await uploadToInputDir(file, apiUrl)).name).toBe(
            'uploaded.safetensors',
        );
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(2);
    });

    it('sends the file again when the proxy answers for a container that is not there', async () => {
        let sends = 0;
        const fetchMock = makeFetch({
            upload: () => {
                sends++;
                return sends === 1
                    ? http(502, '<html>nope</html>')
                    : http(200, { name: 'uploaded.safetensors' });
            },
        });
        vi.stubGlobal('fetch', fetchMock);

        expect((await uploadToInputDir(file, apiUrl)).name).toBe(
            'uploaded.safetensors',
        );
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(2);
    });

    it('does not send a file again the server looked at and rejected', async () => {
        const fetchMock = makeFetch({ upload: () => http(200, {}) });
        vi.stubGlobal('fetch', fetchMock);

        await expect(uploadToInputDir(file, apiUrl)).rejects.toThrow(
            'no name in response',
        );
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    });

    it('reports a server that never answers instead of posting into the dark', async () => {
        vi.useFakeTimers();
        const fetchMock = makeFetch({ queue: () => new Error('offline') });
        vi.stubGlobal('fetch', fetchMock);

        const upload = uploadToInputDir(file, apiUrl);
        // The expectation is attached before the clock moves: the rejection
        // lands while the budget is still being burned away.
        const rejected = expect(upload).rejects.toThrow('not answering');
        await vi.advanceTimersByTimeAsync(SERVER_READY_TIMEOUT_MS + 1000);

        await rejected;
        expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(0);
    });
});
