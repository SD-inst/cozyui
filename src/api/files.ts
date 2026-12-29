import { cleanUploadName } from '../utils/uploadName';

export class FileMissingError extends Error {
    constructor(filename: string) {
        super(`File not found on server: ${filename}`);
    }
}

// A cold container can take ~1 minute to start up. Any network probe that may
// have to wait for it (the refmod HEAD check, the warm-up) gets a generous
// timeout: long enough to survive a cold start, short enough that a dead server
// can't freeze a generation in WAITING forever.
export const FETCH_TIMEOUT_MS = 90_000;

// An AbortSignal that aborts after `ms`, so a stalled request fails instead of
// hanging indefinitely.
export const timedSignal = (ms = FETCH_TIMEOUT_MS): AbortSignal => {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), ms);
    controller.signal.addEventListener('abort', () => clearTimeout(id));
    return controller.signal;
};

// Waking a stopped container is itself a request, and it is the request most
// likely to be lost: the container comes up on network interfaces that did not
// exist a moment ago, and a browser cuts its in-flight sockets when the network
// under it changes — a client on the host running ComfyUI sees exactly that, and
// reports the anonymous "NetworkError when attempting to fetch resource.". So a
// file never rides on the request that wakes the server: a cheap GET does the
// waking, it costs nothing to repeat when the churn cuts it, and the upload
// starts only once something is answering on the other side. The budget is the
// front proxy's own start attempt — it holds the request for a minute before it
// retries the start — plus the wait for a container that answers its healthcheck
// before it serves HTTP. A server that is simply not running costs this much and
// no more, which is what every other probe of this module already costs.
export const SERVER_READY_TIMEOUT_MS = 2 * 60_000;

// Between two wake probes: long enough not to poke a container that is still
// booting every few milliseconds, short enough that a probe the browser cut is
// replaced at once.
const WAKE_RETRY_DELAY_MS = 2_000;

// The upload is sent twice at most. A second cut means the server is not coming
// up, and the user hears about that instead of watching a progress bar that has
// nothing behind it.
const UPLOAD_ATTEMPTS = 2;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ask the server for something small until it answers — which starts a stopped
 * container on the way, the same as any other request would.
 *
 * The probe is repeated rather than merely awaited because the answer is not the
 * only thing that can end it: the socket of the very request that woke the
 * container is the one the browser is likeliest to drop, at the moment the
 * container's interfaces appear. A GET is cheap to lose and cheap to send again;
 * a file is neither.
 *
 * Reports whether the server answered within `budgetMs` — callers that cannot
 * wait the whole budget pass a smaller one.
 */
export const wakeServer = async (
    apiUrl: string,
    budgetMs = SERVER_READY_TIMEOUT_MS,
): Promise<boolean> => {
    const deadline = Date.now() + budgetMs;
    for (;;) {
        try {
            const r = await fetch(apiUrl + '/api/queue', {
                // A cached 200 would read as a server that is up right now.
                cache: 'no-store',
                signal: timedSignal(),
            });
            // Anything short of a server failure means something is listening:
            // an endpoint this deployment does not know answers too, and
            // spinning on it until the budget ran out would look like a dead
            // server to the caller and to the user.
            if (r.status < 500) {
                return true;
            }
        } catch {
            // The probe's own timeout, or the socket cut under us — both mean
            // "ask again", as long as there is budget left to ask with.
        }
        if (Date.now() >= deadline) {
            return false;
        }
        await sleep(WAKE_RETRY_DELAY_MS);
    }
};

// ComfyUI looked at the file and said no. Nothing about a second send changes
// that, so it is the one failure the upload loop does not repeat.
class PermanentUploadError extends Error {}

// One send of the file. `sent` is reused, not rebuilt, so every attempt carries
// the same name and the same bytes.
const postUpload = async (apiUrl: string, sent: File): Promise<string> => {
    const formData = new FormData();
    formData.append('image', sent);
    const r = await fetch(apiUrl + '/api/upload/image', {
        method: 'POST',
        body: formData,
        signal: timedSignal(),
    });
    if (r.status >= 500) {
        // The proxy answering for a container that is not there yet. The file
        // says nothing about it; ask again once something is listening.
        throw new Error(`Upload failed: HTTP ${r.status}`);
    }
    const j = await r.json().catch(() => undefined);
    if (!j?.name) {
        throw new PermanentUploadError('Upload failed: no name in response');
    }
    return j.name;
};

const viewUrl = (apiUrl: string, filename: string): string => {
    const params = new URLSearchParams();
    params.set('subfolder', '');
    params.set('type', 'input');
    params.set('filename', filename);
    return apiUrl + '/api/view?' + params.toString();
};

// Upload a file into ComfyUI's `input` folder. The client prefixes the name
// with a timestamp so a re-sent file never collides with an older one, and the
// server may prefix it again on a collision — so the name in the response is
// the only reliable identity for the file afterwards. The File that was
// actually sent (renamed) comes back too: callers hand it to `onUpload`
// callbacks that expect the uploaded name.
// `name` overrides the generated one (crop dialogs and masks pick their own).
//
// The file is sent to a server that is already answering, and once more if the
// send is cut — see `wakeServer` for why the request that wakes a stopped
// container is the wrong one to carry a file on.
export const uploadToInputDir = async (
    file: File,
    apiUrl: string,
    options?: { name?: string },
): Promise<{ name: string; file: File }> => {
    const sent = new File(
        [file],
        // A restored or pasted file can arrive without a name; the timestamp
        // prefix keeps it unique either way.
        options?.name ??
            new Date().getTime() + '_' + cleanUploadName(file.name || ''),
        { type: file.type },
    );
    const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
    for (let attempt = 1; ; attempt++) {
        if (!(await wakeServer(apiUrl, deadline - Date.now()))) {
            throw new Error('Upload failed: the server is not answering');
        }
        try {
            return { name: await postUpload(apiUrl, sent), file: sent };
        } catch (e) {
            if (
                e instanceof PermanentUploadError ||
                attempt >= UPLOAD_ATTEMPTS ||
                Date.now() >= deadline
            ) {
                throw e;
            }
            // The socket went away with the answer unwritten. Whether the file
            // itself arrived is unknowable from here — and a duplicate under a
            // second name costs one entry in a folder that is emptied anyway,
            // while a file the user believes they uploaded costs the run.
        }
    }
};

export const uploadFile = async (
    file: File,
    apiUrl: string,
): Promise<string> => (await uploadToInputDir(file, apiUrl)).name;

// What a HEAD probe against `/api/view` can conclude. Only a real HTTP 404
// means the file is gone; a timeout, a refused connection or a non-404 failure
// is "unknown" — treating those as "missing" makes a wedged server look like a
// mass deletion and triggers a storm of re-uploads.
export type FilePresence = 'present' | 'missing' | 'unknown';

type FileProbe = {
    presence: FilePresence;
    // Reported by the server for a present file; used to decide whether a copy
    // is worth keeping locally.
    size?: number;
};

export const probeFileFull = async (
    filename: string,
    apiUrl: string,
): Promise<FileProbe> => {
    try {
        const r = await fetch(viewUrl(apiUrl, filename), {
            method: 'HEAD',
            // Bypass the HTTP cache: a cached 200 would make us believe a file
            // still exists right after the server deleted it.
            cache: 'no-store',
            signal: timedSignal(),
        });
        if (r.ok) {
            const length = Number(r.headers?.get?.('content-length'));
            return {
                presence: 'present',
                size: Number.isFinite(length) ? length : undefined,
            };
        }
        return { presence: r.status === 404 ? 'missing' : 'unknown' };
    } catch {
        return { presence: 'unknown' };
    }
};

export const probeFile = async (
    filename: string,
    apiUrl: string,
): Promise<FilePresence> => (await probeFileFull(filename, apiUrl)).presence;

export const fileOnServer = async (
    filename: string,
    apiUrl: string,
): Promise<boolean> => (await probeFile(filename, apiUrl)) === 'present';

/**
 * Ensure `file` is available on the server and return the filename to use.
 * If `filename` is given and still exists on the server, it is reused;
 * otherwise `file` is (re-)uploaded and the new server name is returned.
 * When the server cannot be reached at all, the stored name is kept as is:
 * re-uploading a copy we cannot confirm to be lost only piles duplicates onto
 * whatever is still on the server.
 */
export const ensureFileOnServer = async (
    file: File,
    filename: string | undefined,
    apiUrl: string,
): Promise<string> => {
    if (filename) {
        const presence = await probeFile(filename, apiUrl);
        if (presence === 'present') {
            return filename;
        }
        if (presence === 'unknown') {
            return filename;
        }
    }
    return uploadFile(file, apiUrl);
};

export const getFileFromServer = async (
    filename: string,
    apiUrl: string,
): Promise<File> => {
    const r = await fetch(viewUrl(apiUrl, filename), { signal: timedSignal() });
    if (r.status === 404) {
        throw new FileMissingError(filename);
    }
    if (!r.ok) {
        throw new Error(`Failed to fetch file ${filename}: HTTP ${r.status}`);
    }
    const blob = await r.blob();
    return new File([blob], filename, { type: blob.type });
};
