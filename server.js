import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(ROOT_DIR, 'public');
const LASTFM_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

loadEnv(resolve(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || '3000');
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
  throw new Error('PORT must be a whole number from 1 to 65535.');
}
const HOST = `${process.env.HOST || '127.0.0.1'}`.trim() || '127.0.0.1';
const API_KEY = `${process.env.API_KEY || ''}`.trim();
const artistTagCache = new Map();
const artistCloudCache = new Map();
const artistCloudInFlight = new Map();
const ARTIST_CLOUD_CACHE_TTL_MS = 15 * 60 * 1000;

function loadEnv(filePath) {
  if (!existsSync(filePath)) {
    return;
  }

  const contents = readFileSync(filePath, 'utf8');
  for (const rawLine of contents.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const separator = line.indexOf('=');
    if (separator === -1) {
      continue;
    }

    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/gu, '');
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function createHttpError(status, message, details) {
  const error = new Error(message);
  error.status = status;
  error.details = details;
  return error;
}

function sendJson(response, statusCode, payload) {
  if (response.destroyed || response.writableEnded) {
    return;
  }

  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
  });
  response.end(JSON.stringify(payload));
}

function sendMethodNotAllowed(response, methods) {
  response.writeHead(405, {
    Allow: methods.join(', '),
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
  });
  response.end(JSON.stringify({ error: `Use ${methods.join(' or ')} for this endpoint.` }));
}

function readJsonBody(request) {
  const contentLength = Number(request.headers?.['content-length'] || 0);
  if (contentLength > 1024 * 1024) {
    return Promise.reject(createHttpError(413, 'Request body is too large.'));
  }

  if (request.body !== undefined) {
    const bodySize = Buffer.isBuffer(request.body)
      ? request.body.length
      : Buffer.byteLength(typeof request.body === 'string'
        ? request.body
        : JSON.stringify(request.body) || '');
    if (bodySize > 1024 * 1024) {
      return Promise.reject(createHttpError(413, 'Request body is too large.'));
    }

    if (request.body === null || request.body === '') {
      return Promise.resolve({});
    }

    if (typeof request.body === 'object' && !Buffer.isBuffer(request.body)) {
      return Promise.resolve(request.body);
    }

    try {
      return Promise.resolve(JSON.parse(Buffer.isBuffer(request.body)
        ? request.body.toString('utf8')
        : `${request.body}`));
    } catch (error) {
      return Promise.reject(createHttpError(400, 'Request body must be valid JSON.', error.message));
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on('data', (chunk) => {
      if (tooLarge) {
        return;
      }

      size += chunk.length;
      if (size > 1024 * 1024) {
        tooLarge = true;
        chunks.length = 0;
        reject(createHttpError(413, 'Request body is too large.'));
        return;
      }

      chunks.push(chunk);
    });

    request.on('end', () => {
      if (tooLarge) {
        return;
      }

      if (!chunks.length) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(createHttpError(400, 'Request body must be valid JSON.', error.message));
      }
    });

    request.on('error', (error) => reject(createHttpError(400, 'Unable to read request body.', error.message)));
  });
}

function sleep(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function normalizeLabel(value, fallback = 'Unknown') {
  const cleaned = `${value || ''}`.replace(/\s+/gu, ' ').trim();
  return cleaned || fallback;
}

function normalizeKey(value) {
  return normalizeLabel(value, '').toLowerCase();
}

function parsePositiveNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function pickArtist(rawArtist) {
  if (typeof rawArtist === 'string') {
    return rawArtist;
  }

  return rawArtist?.name || rawArtist?.['#text'] || '';
}

function normalizeTrack(rawTrack) {
  const timestamp = Number(rawTrack?.date?.uts || 0);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  return {
    album: normalizeLabel(rawTrack?.album?.['#text'], ''),
    artist: normalizeLabel(pickArtist(rawTrack?.artist), 'Unknown Artist'),
    loved: rawTrack?.loved === '1',
    timestamp,
    track: normalizeLabel(rawTrack?.name, 'Unknown Track'),
  };
}

function normalizeScrobblePayload(data) {
  const attributes = data?.recenttracks?.['@attr'] || {};
  const rawTracks = data?.recenttracks?.track;
  const tracks = (Array.isArray(rawTracks) ? rawTracks : rawTracks ? [rawTracks] : [])
    .map(normalizeTrack)
    .filter(Boolean);

  return {
    page: Number(attributes.page || 1),
    perPage: Number(attributes.perPage || tracks.length || 0),
    totalPages: Number(attributes.totalPages || 1),
    totalTracks: Number(attributes.total || tracks.length || 0),
    tracks,
    user: attributes.user || '',
  };
}

function normalizeTopArtist(rawArtist) {
  const artist = normalizeLabel(rawArtist?.name, '');
  if (!artist) {
    return null;
  }

  const rank = Number.parseInt(rawArtist?.['@attr']?.rank || '', 10);

  return {
    artist,
    playcount: parsePositiveNumber(rawArtist?.playcount, 0),
    rank: Number.isFinite(rank) && rank > 0 ? rank : null,
    url: normalizeLabel(rawArtist?.url, ''),
  };
}

function normalizeTopArtistsPayload(data) {
  const attributes = data?.topartists?.['@attr'] || {};
  const rawArtists = data?.topartists?.artist;
  const artists = (Array.isArray(rawArtists) ? rawArtists : rawArtists ? [rawArtists] : [])
    .map(normalizeTopArtist)
    .filter(Boolean);

  return {
    artists,
    page: Number(attributes.page || 1),
    perPage: Number(attributes.perPage || artists.length || 0),
    totalArtists: Number(attributes.total || artists.length || 0),
    totalPages: Number(attributes.totalPages || 1),
    user: attributes.user || '',
  };
}

async function callLastFm(params, attempt = 0) {
  if (!API_KEY) {
    throw createHttpError(500, 'Missing API_KEY in .env.');
  }

  const url = new URL(LASTFM_ENDPOINT);
  const finalParams = {
    api_key: API_KEY,
    format: 'json',
    ...params,
  };

  for (const [key, value] of Object.entries(finalParams)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }

    url.searchParams.set(key, `${value}`);
  }

  let response;
  try {
    response = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw createHttpError(504, 'Last.fm took too long to respond. Please try again.');
    }

    throw createHttpError(502, 'Unable to reach Last.fm.', error.message);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    if ((response.status === 429 || response.status >= 500) && attempt < 2) {
      await sleep(400 * (attempt + 1));
      return callLastFm(params, attempt + 1);
    }

    throw createHttpError(response.status, data?.message || `Last.fm request failed with ${response.status}.`);
  }

  if (data?.error) {
    if ((data.error === 11 || data.error === 16 || data.error === 29) && attempt < 2) {
      await sleep(500 * (attempt + 1));
      return callLastFm(params, attempt + 1);
    }

    throw createHttpError(400, data.message || 'Last.fm returned an error.', { code: data.error });
  }

  return data;
}

async function mapWithConcurrency(items, concurrency, worker) {
  if (!items.length) {
    return [];
  }

  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));
  return results;
}

async function getArtistTags(artist) {
  const normalizedArtist = normalizeLabel(artist, '');
  const cacheKey = normalizeKey(normalizedArtist);
  if (!cacheKey) {
    return null;
  }

  const cached = artistTagCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const data = await callLastFm({
      artist: normalizedArtist,
      autocorrect: 1,
      method: 'artist.getTopTags',
    });

    const rawTags = Array.isArray(data?.toptags?.tag)
      ? data.toptags.tag
      : data?.toptags?.tag
        ? [data.toptags.tag]
        : [];

    const tags = rawTags
      .map((tag) => ({
        count: Number(tag?.count || 0),
        name: normalizeLabel(tag?.name, ''),
      }))
      .filter((tag) => tag.name)
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name))
      .slice(0, 5);

    const record = {
      artist: normalizedArtist,
      fetchedAt: Date.now(),
      primaryTag: tags[0]?.name || 'untagged',
      tags,
    };

    artistTagCache.set(cacheKey, record);
    return record;
  } catch (error) {
    const fallback = {
      artist: normalizedArtist,
      fetchedAt: Date.now(),
      primaryTag: 'untagged',
      tags: [],
    };

    artistTagCache.set(cacheKey, fallback);
    return fallback;
  }
}

async function getTopArtistsForUser(user, limit = 500) {
  const artistsByKey = new Map();
  let page = 1;
  let totalArtists = 0;
  let totalPages = 1;
  let perPage = limit;
  let responseUser = user;

  while (page <= totalPages && artistsByKey.size < limit) {
    const payload = normalizeTopArtistsPayload(
      await callLastFm({
        limit,
        method: 'user.getTopArtists',
        page,
        period: 'overall',
        user,
      }),
    );

    responseUser = payload.user || responseUser;
    totalArtists = payload.totalArtists || totalArtists;
    totalPages = payload.totalPages || 1;
    perPage = payload.perPage || perPage;

    if (!payload.artists.length) {
      break;
    }

    for (const artist of payload.artists) {
      const artistKey = normalizeKey(artist.artist);
      if (!artistKey || artistsByKey.has(artistKey)) {
        continue;
      }

      artistsByKey.set(artistKey, {
        ...artist,
        rank: artist.rank || artistsByKey.size + 1,
      });

      if (artistsByKey.size >= limit) {
        break;
      }
    }

    if (artistsByKey.size >= limit || perPage >= limit) {
      break;
    }

    page += 1;
  }

  return {
    artists: [...artistsByKey.values()].slice(0, limit),
    totalArtists: totalArtists || artistsByKey.size,
    user: responseUser,
  };
}

function summarizeArtistCloudTags(artists) {
  const totals = new Map();

  for (const artist of artists) {
    const seen = new Set();

    for (const tag of artist.tags || []) {
      const tagName = normalizeLabel(tag?.name, '');
      const tagKey = normalizeKey(tagName);
      if (!tagKey || seen.has(tagKey)) {
        continue;
      }

      seen.add(tagKey);
      const current = totals.get(tagKey) || {
        artistCount: 0,
        name: tagName,
        totalPlaycount: 0,
        totalTagCount: 0,
      };

      current.artistCount += 1;
      current.totalPlaycount += artist.playcount;
      current.totalTagCount += parsePositiveNumber(tag?.count, 0);
      totals.set(tagKey, current);
    }
  }

  return [...totals.values()]
    .sort(
      (left, right) =>
        right.totalPlaycount - left.totalPlaycount ||
        right.artistCount - left.artistCount ||
        right.totalTagCount - left.totalTagCount ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 18);
}

async function buildArtistCloud(user) {
  const topArtists = await getTopArtistsForUser(user, 500);
  const tagRecords = await mapWithConcurrency(topArtists.artists, 6, (artist) => getArtistTags(artist.artist));
  const artists = topArtists.artists.map((artist, index) => {
    const tagRecord = tagRecords[index] || null;

    return {
      id: normalizeKey(artist.artist),
      name: artist.artist,
      playcount: artist.playcount,
      primaryTag: tagRecord?.primaryTag || 'untagged',
      rank: artist.rank || index + 1,
      tags: Array.isArray(tagRecord?.tags) ? tagRecord.tags : [],
      url: artist.url || '',
    };
  });

  return {
    artists,
    fetchedAt: Date.now(),
    summary: {
      topTags: summarizeArtistCloudTags(artists),
      totalArtists: artists.length,
      totalPlaycount: artists.reduce((total, artist) => total + artist.playcount, 0),
    },
    user: topArtists.user || user,
  };
}

async function getArtistCloud(user) {
  const cacheKey = normalizeKey(user);
  if (!cacheKey) {
    throw createHttpError(400, 'Provide a Last.fm username in the user query parameter.');
  }

  const now = Date.now();
  const cached = artistCloudCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < ARTIST_CLOUD_CACHE_TTL_MS) {
    return cached.payload;
  }

  const inFlight = artistCloudInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const pending = buildArtistCloud(user)
    .then((payload) => {
      artistCloudCache.set(cacheKey, {
        fetchedAt: Date.now(),
        payload,
      });
      return payload;
    })
    .finally(() => {
      artistCloudInFlight.delete(cacheKey);
    });

  artistCloudInFlight.set(cacheKey, pending);
  return pending;
}

function getRequiredUser(searchParams) {
  const user = normalizeLabel(searchParams.get('user'), '');
  if (!user) {
    throw createHttpError(400, 'Provide a Last.fm username in the user query parameter.');
  }

  return user;
}

function buildScrobbleParams(searchParams) {
  const params = {
    extended: 1,
    limit: 200,
    method: 'user.getRecentTracks',
    user: getRequiredUser(searchParams),
  };

  const page = searchParams.get('page');
  if (page) {
    const pageNumber = Number(page);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) {
      throw createHttpError(400, 'Page must be a positive whole number.');
    }

    params.page = pageNumber;
  }

  const from = searchParams.get('from');
  if (from) {
    const fromTimestamp = Number(from);
    if (!Number.isSafeInteger(fromTimestamp) || fromTimestamp <= 0) {
      throw createHttpError(400, 'From must be a positive Unix timestamp.');
    }

    params.from = fromTimestamp;
  }

  const to = searchParams.get('to');
  if (to) {
    const toTimestamp = Number(to);
    if (!Number.isSafeInteger(toTimestamp) || toTimestamp <= 0) {
      throw createHttpError(400, 'To must be a positive Unix timestamp.');
    }

    params.to = toTimestamp;
  }

  if (params.from && params.to && params.from > params.to) {
    throw createHttpError(400, 'From must be on or before to.');
  }

  return params;
}

async function handleApiRequest(request, response, url) {
  const { pathname, searchParams } = url;

  if (pathname === '/api/health') {
    if (request.method !== 'GET') {
      sendMethodNotAllowed(response, ['GET']);
      return;
    }

    sendJson(response, 200, {
      apiKeyConfigured: Boolean(API_KEY),
      ok: true,
    });
    return;
  }

  if (pathname === '/api/scrobbles/meta') {
    if (request.method !== 'GET') {
      sendMethodNotAllowed(response, ['GET']);
      return;
    }

    const payload = await callLastFm({
      ...buildScrobbleParams(searchParams),
      page: 1,
    });

    sendJson(response, 200, normalizeScrobblePayload(payload));
    return;
  }

  if (pathname === '/api/scrobbles/page') {
    if (request.method !== 'GET') {
      sendMethodNotAllowed(response, ['GET']);
      return;
    }

    const params = buildScrobbleParams(searchParams);
    if (!params.page) {
      throw createHttpError(400, 'Page is required for /api/scrobbles/page.');
    }

    const payload = await callLastFm(params);
    sendJson(response, 200, normalizeScrobblePayload(payload));
    return;
  }

  if (pathname === '/api/artist-tags') {
    if (request.method !== 'POST') {
      sendMethodNotAllowed(response, ['POST']);
      return;
    }

    const body = await readJsonBody(request);
    const inputArtists = Array.isArray(body?.artists) ? body.artists : [];
    const deduped = Array.from(
      new Map(
        inputArtists
          .map((artist) => normalizeLabel(artist, ''))
          .filter(Boolean)
          .map((artist) => [normalizeKey(artist), artist]),
      ).values(),
    ).slice(0, 500);

    if (!deduped.length) {
      throw createHttpError(400, 'Provide an artists array with at least one artist name.');
    }

    const records = await mapWithConcurrency(deduped, 4, getArtistTags);
    sendJson(response, 200, {
      artists: Object.fromEntries(
        records
          .filter(Boolean)
          .map((record) => [normalizeKey(record.artist), record]),
      ),
    });
    return;
  }

  if (pathname === '/api/artist-cloud') {
    if (request.method !== 'GET') {
      sendMethodNotAllowed(response, ['GET']);
      return;
    }

    throw createHttpError(410, 'Artist cloud now builds locally from browser-stored data. Load a user from Input first.');
  }

  throw createHttpError(404, 'API endpoint not found.');
}

export { handleApiRequest };

async function serveStatic(pathname, response) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw createHttpError(400, 'Request path is not valid URL encoding.');
  }

  const requestedPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^[/\\]+/u, '');
  const filePath = resolve(PUBLIC_DIR, requestedPath || 'index.html');
  const safePath = relative(PUBLIC_DIR, filePath);

  if (safePath.startsWith('..') || isAbsolute(safePath)) {
    throw createHttpError(403, 'Forbidden.');
  }

  try {
    const file = await readFile(filePath);
    const isLocalAppAsset = ['.html', '.css', '.js'].includes(extname(filePath));
    response.writeHead(200, {
      'Cache-Control': isLocalAppAsset ? 'no-store' : 'public, max-age=3600',
      'Content-Type': MIME_TYPES[extname(filePath)] || 'application/octet-stream',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
    });
    response.end(file);
  } catch (error) {
    if (error?.code === 'ENOENT' && !extname(safePath)) {
      const indexFile = await readFile(resolve(PUBLIC_DIR, 'index.html'));
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/html; charset=utf-8',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
      });
      response.end(indexFile);
      return;
    }

    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(async (request, response) => {
    const startedAt = Date.now();
    let requestPath = '/';
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      requestPath = url.pathname;
      if (url.pathname.startsWith('/api/')) {
        console.log(`[${new Date().toISOString()}] ${request.method || 'GET'} ${url.pathname}`);
      }

      if (url.pathname.startsWith('/api/')) {
        await handleApiRequest(request, response, url);
        console.log(`[${new Date().toISOString()}] ${url.pathname} completed in ${Date.now() - startedAt}ms`);
        return;
      }

      await serveStatic(url.pathname, response);
    } catch (error) {
      console.error(`[${new Date().toISOString()}] ${request.method || 'GET'} ${requestPath} failed`, error?.message || error);
      const status = error?.status || (error?.code === 'ENOENT' ? 404 : 500);
      sendJson(response, status, {
        details: error?.details,
        error: error?.message || 'Unexpected server error.',
      });
    }
  });

  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.on('error', (error) => {
    console.error(`Graph FM could not start on ${HOST}:${PORT}: ${error.message}`);
    process.exitCode = 1;
  });

  server.listen(PORT, HOST, () => {
    console.log(`Graph FM running on http://${HOST}:${PORT}`);
  });
}
