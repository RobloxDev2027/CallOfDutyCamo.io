'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const handlers = {};
const writes = [];
const fetchOptions = [];
const scope = 'https://example.test/project/';

let failCache = false;
let failNetwork = false;
let fallback = null;
let network = 0;

const cache = {
    addAll: async () => {},
    put: async req => {
        writes.push(req.url);
    },
    match: async req => {
        if (failCache) throw Error('cache unavailable');
        return typeof fallback === 'function' ? fallback(req) : fallback;
    }
};

const self = {
    location: { origin: 'https://example.test' },
    registration: { scope },
    addEventListener: (key, fn) => handlers[key] = fn,
    skipWaiting: async () => {},
    clients: {
        claim: async () => {}
    }
};

const caches = {
    open: async () => cache,
    keys: async () => [],
    delete: async () => true,
    match: async () => fallback
};

const result = {
    ok: true,
    type: 'basic',
    clone() {
        return this;
    }
};

let networkResult = result;

vm.runInNewContext(source, {
    self,
    caches,
    URL,
    Set,
    fetch: async (req, opts) => {
        network++;
        fetchOptions.push(opts);

        if (failNetwork) throw Error('network unavailable');

        return networkResult;
    },
    Response: {
        error: () => ({ offline: true })
    }
});

// Validate service worker version and cache identifier.
const version = source.match(/\/\*\s*MW4Camo v(\d+\.\d+\.\d+)/);
const cacheVersion = source.match(/const\s+CACHE\s*=\s*['"]mw4camo-v(\d+\.\d+\.\d+)-offline\d*['"]\s*;/);

assert.ok(version, 'Missing service worker version');
assert.ok(cacheVersion, 'Invalid service worker cache identifier');
assert.equal(version[1], cacheVersion[1], 'Service worker and cache versions do not match');

assert.ok(source.includes("{cache:'reload'}"));
assert.match(source, /ui-v10\.css/);
assert.equal(typeof handlers.fetch, 'function', 'Missing fetch handler');

function request(url, { mode = 'same-origin', method = 'GET' } = {}) {
    let response;
    const tasks = [];

    const event = {
        request: { url, mode, method },
        respondWith: p => response = p,
        waitUntil: p => tasks.push(Promise.resolve(p))
    };

    handlers.fetch(event);

    return { response, tasks };
}

(async () => {
    // Reject unrelated origins.
    let x = request('https://unrelated.test/file.js');
    assert.equal(x.response, undefined);

    // Reject unknown assets.
    x = request(scope + 'unknown.json');
    assert.equal(x.response, undefined);

    // Reject unsupported HTTP methods.
    x = request(scope + 'app.js', { method: 'POST' });
    assert.equal(x.response, undefined);

    // Fresh publisher snapshots must bypass caching.
    x = request(scope + 'data/patches.json?_fresh=999');
    assert.ok(x.response);
    await x.response;
    assert.equal(writes.length, 0, 'Live snapshot is never cached');

    // Known shell assets may be cached.
    x = request(scope + 'app.js');
    await x.response;
    await Promise.all(x.tasks);
    assert.equal(writes.length, 1, 'Known shell script may be cached');

    // Arbitrary query parameters must not expand the cache.
    x = request(scope + 'app.js?cachebust=1');
    assert.equal(x.response, undefined, 'Arbitrary query URLs do not expand cache');

    // Shared links must remain accessible.
    x = request(scope + '?share=MW4C2-EXAMPLE', { mode: 'navigate' });
    assert.ok(x.response, 'Offline share link navigation remains intercepted');

    await x.response;
    await Promise.all(x.tasks);

    assert.equal(writes.length, 1, 'Share URL never creates a new cache entry');
    assert.equal(network, 3);
    assert.equal(fetchOptions[1].cache, 'no-cache');

    // Server errors must recover from the cache.
    const cached = { cached: true };

    fallback = cached;
    networkResult = { ok: false, status: 503 };

    x = request(scope + 'app.js');
    assert.equal(await x.response, cached);

    // HTTP 404 must not incorrectly return cached content.
    networkResult = { ok: false, status: 404 };

    x = request(scope + 'app.js');
    assert.equal(await x.response, networkResult);

    // Fresh requests must never fall back to cached content.
    networkResult = { ok: false, status: 503 };

    x = request(scope + 'app.js?_fresh=1');
    assert.notEqual(await x.response, cached, 'Fresh source never falls back');

    // Root navigation must recover from cached index.html.
    fallback = req => (typeof req === 'string' ? req : req.url) === scope + 'index.html' ? cached : null;

    x = request(scope + '?share=example', { mode: 'navigate' });
    assert.equal(await x.response, cached, 'Root 503 recovers from cached index');

    // Network failure must recover from cached content.
    fallback = cached;
    failNetwork = true;

    x = request(scope + 'app.js');
    assert.equal(await x.response, cached);

    // Simultaneous network and cache failures must be handled.
    failCache = true;

    x = request(scope + 'app.js');
    assert.equal((await x.response).offline, true);

    // Cache failure must preserve the original server response.
    failNetwork = false;
    networkResult = { ok: false, status: 503 };

    x = request(scope + 'app.js');
    assert.equal(await x.response, networkResult);

    console.log(`Service worker v${version[1]} verified successfully.`);
    console.log('PASS: Cache version consistency');
    console.log('PASS: Bounded caching');
    console.log('PASS: Same-origin protection');
    console.log('PASS: HTTP method validation');
    console.log('PASS: Fresh publisher bypass');
    console.log('PASS: Offline share navigation');
    console.log('PASS: HTTP error recovery');
    console.log('PASS: Network failure recovery');
    console.log('PASS: Cache failure recovery');
})().catch(error => {
    console.error('Service worker verification failed:', error);
    process.exitCode = 1;
});
