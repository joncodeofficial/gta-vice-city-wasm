const OPFS_MARKER = '_game_ready';

// Every file the app needs to run offline: { path: content hash }. `vite build`
// fills it in (vite.config.js); it stays empty in development.
const APP_FILES = {
    "assets/index-BDkgUKWu.css": "3d9eb9b8e597",
    "assets/index-BsP69-N7.js": "eb5853819994",
    "assets/worker-CL9dGf8F.js": "58838b7baef6",
    "engine/index.js": "51464d814b45",
    "engine/modules/asm_consts/en.js": "0638ff423fef",
    "engine/modules/audio.js": "6e6fabeaee78",
    "engine/modules/cheats.js": "37cbff6a64cc",
    "engine/modules/events.js": "ee27d72e4420",
    "engine/modules/fetch.js": "d69a13b55135",
    "engine/modules/fs.js": "2abc098dd446",
    "engine/modules/graphics.js": "6fe5512c1c0c",
    "engine/modules/loader.js": "10df0048bd15",
    "engine/modules/main.js": "44a846ce7b89",
    "engine/modules/runtime.js": "c5805b89ae83",
    "engine/vc-sky-en-v6.wasm": "db6aa7b9169a",
    "icons/icon-192.png": "49b80881907a",
    "icons/icon-512.png": "aaf9edc433b5",
    "icons/icon-maskable-512.png": "60c309c97307",
    "icons/icon.svg": "d10034f6bf86",
    "index.html": "8a4bae0fcf9f",
    "manifest.json": "a7e58c0f5881"
};
const APP_CACHE = 'app';

const CONTENT_TYPES = new Map([
    ['.wasm', 'application/wasm'],
    ['.js', 'application/javascript'],
    ['.json', 'application/json'],
    ['.html', 'text/html; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.txt', 'text/plain; charset=utf-8'],
    ['.png', 'image/png'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.gif', 'image/gif'],
    ['.svg', 'image/svg+xml'],
    ['.wav', 'audio/wav'],
    ['.mp3', 'audio/mpeg'],
    ['.ogg', 'audio/ogg'],
    ['.adf', 'application/octet-stream'],
    ['.dat', 'application/octet-stream'],
    ['.dff', 'application/octet-stream'],
    ['.txd', 'application/octet-stream'],
    ['.col', 'application/octet-stream'],
    ['.ipl', 'application/octet-stream'],
    ['.ide', 'application/octet-stream'],
    ['.ifp', 'application/octet-stream'],
    ['.img', 'application/octet-stream'],
    ['.dir', 'application/octet-stream'],
    ['.raw', 'application/octet-stream'],
    ['.bin', 'application/octet-stream'],
]);

// The hash in the URL makes each cached copy belong to one version of a file,
// and gets it past any older copy in the HTTP or CDN caches.
const cacheUrl = (path) => new URL(`${path}?h=${APP_FILES[path]}`, self.registration.scope).href;

// Installing fails unless every file is stored, so the previous version keeps
// working offline until the new one is complete. Unchanged files are kept.
async function storeApp() {
    const cache = await caches.open(APP_CACHE);
    await Promise.all(Object.keys(APP_FILES).map(async (path) => {
        const url = cacheUrl(path);
        if (!(await cache.match(url))) await cache.add(url);
    }));
}

async function removeOldFiles() {
    const cache = await caches.open(APP_CACHE);
    const current = new Set(Object.keys(APP_FILES).map(cacheUrl));
    for (const request of await cache.keys()) {
        if (!current.has(request.url)) await cache.delete(request);
    }
}

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(storeApp());
});
self.addEventListener('activate', (event) => {
    event.waitUntil(removeOldFiles().then(() => self.clients.claim()));
});

// The APP_FILES entry a URL asks for, or undefined.
function appFile(url) {
    const scope = new URL(self.registration.scope);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return undefined;
    const path = url.pathname.slice(scope.pathname.length) || 'index.html';
    return Object.hasOwn(APP_FILES, path) ? path : undefined;
}

// Online, always checks with the server, so a deploy shows up at once (an
// unchanged file costs a 304). Offline, uses the stored copy.
async function serveApp(request, path) {
    const stored = async () => (await caches.open(APP_CACHE)).match(cacheUrl(path));
    try {
        const response = await fetch(request, { cache: 'no-cache' });
        return response.ok ? response : (await stored()) || response;
    } catch (error) {
        const copy = await stored();
        if (copy) return copy;
        throw error;
    }
}

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    const path = url.pathname;
    if ((path.startsWith('/vcsky/') || path.startsWith('/vcbr/')) &&
        (event.request.method === 'GET' || event.request.method === 'HEAD')) {
        event.respondWith(serveFromOPFS(event.request, path));
        return;
    }

    const appPath = event.request.method === 'GET' ? appFile(url) : undefined;
    if (appPath) event.respondWith(serveApp(event.request, appPath));
});

function getContentType(filename) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.wasm.br')) return 'application/wasm';
    if (lower.endsWith('.js.br')) return 'application/javascript';
    if (lower.endsWith('.json.br')) return 'application/json';
    if (lower.endsWith('.css.br')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.html.br')) return 'text/html; charset=utf-8';

    for (const [ext, type] of CONTENT_TYPES) {
        if (lower.endsWith(ext)) return type;
    }
    return 'application/octet-stream';
}

function buildHeaders(filename, size) {
    const headers = new Headers();
    headers.set('Content-Type', getContentType(filename));
    headers.set('Content-Length', String(size));
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');

    if (filename.toLowerCase().endsWith('.br')) {
        headers.set('Content-Encoding', 'br');
    }

    return headers;
}

function parseRange(rangeHeader, size) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader || '');
    if (!match) return null;

    let start = match[1] === '' ? null : Number(match[1]);
    let end = match[2] === '' ? null : Number(match[2]);

    if (start === null && end === null) return null;
    if (start === null) {
        start = Math.max(0, size - end);
        end = size - 1;
    } else if (end === null || end >= size) {
        end = size - 1;
    }

    if (start > end || start < 0 || end >= size) return null;
    return { start, end };
}

async function serveFromOPFS(request, pathname) {
    try {
        const root = await navigator.storage.getDirectory();
        const parts = pathname.replace(/^\//, '').split('/').map(decodeURIComponent);
        let dir = root;
        for (let i = 0; i < parts.length - 1; i++) {
            dir = await dir.getDirectoryHandle(parts[i]);
        }
        const filename = parts[parts.length - 1];
        const fileHandle = await dir.getFileHandle(filename);
        const file = await fileHandle.getFile();
        const headers = buildHeaders(filename, file.size);

        if (request.method === 'HEAD') {
            return new Response(null, { status: 200, headers });
        }

        const range = parseRange(request.headers.get('Range'), file.size);
        if (range) {
            headers.set('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`);
            headers.set('Content-Length', String(range.end - range.start + 1));
            return new Response(file.slice(range.start, range.end + 1), {
                status: 206,
                headers,
            });
        }

        return new Response(file, { status: 200, headers });
    } catch (error) {
        return new Response('Not found', { status: 404 });
    }
}

self.addEventListener('message', async event => {
    if (event.data.type === 'IS_READY') {
        const ready = await isGameReady();
        const port = event.ports[0] || event.source;
        if (port) port.postMessage({ type: 'IS_READY', ready });
    }
});

async function isGameReady() {
    try {
        const root = await navigator.storage.getDirectory();
        await root.getFileHandle(OPFS_MARKER);
        return true;
    } catch {
        return false;
    }
}
