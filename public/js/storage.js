import { normalizeDataset, normalizeGenreRecord, normalizeGenresByArtist } from './corrections.js';

const DB_NAME = 'graphfm-browser-cache';
const DB_VERSION = 2;
const DATASET_STORE = 'datasets';
const CLOUD_STORE = 'artistClouds';
const TAG_STORE = 'artistTags';
const ACTIVE_DATASET_KEY = 'graphfm.activeDataset';

function normalizeKey(value) {
  return `${value || ''}`.trim().toLowerCase();
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(request.error || new Error('Unable to open browser storage.'));
    };

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(DATASET_STORE)) {
        const datasetStore = database.createObjectStore(DATASET_STORE, { keyPath: 'usernameKey' });
        datasetStore.createIndex('savedAt', 'savedAt');
      }

      if (!database.objectStoreNames.contains(CLOUD_STORE)) {
        const cloudStore = database.createObjectStore(CLOUD_STORE, { keyPath: 'usernameKey' });
        cloudStore.createIndex('savedAt', 'savedAt');
      }

      if (!database.objectStoreNames.contains(TAG_STORE)) {
        database.createObjectStore(TAG_STORE, { keyPath: 'artistKey' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };
  });
}

function awaitRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error('Browser storage request failed.'));
    };
  });
}

function awaitTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };

    transaction.onerror = () => {
      reject(transaction.error || new Error('Browser storage transaction failed.'));
    };

    transaction.onabort = () => {
      reject(transaction.error || new Error('Browser storage transaction was aborted.'));
    };
  });
}

function reviveDataset(record) {
  if (!record) {
    return null;
  }

  return normalizeDataset({
    earliestTimestamp: record.earliestTimestamp,
    genresByArtist: normalizeGenresByArtist(record.genresByArtist || record.artistTags),
    latestTimestamp: record.latestTimestamp,
    savedAt: record.savedAt,
    trackCount: record.trackCount,
    tracks: Array.isArray(record.tracks) ? record.tracks : [],
    username: record.username,
  });
}

function reviveArtistCloud(record) {
  if (!record?.payload) {
    return null;
  }

  return {
    artists: Array.isArray(record.payload.artists) ? record.payload.artists : [],
    savedAt: record.savedAt,
    summary: record.payload.summary || {},
    user: `${record.payload.user || record.username || ''}`.trim(),
  };
}

export function setActiveDataset(username) {
  const key = normalizeKey(username);
  if (key) {
    window.localStorage.setItem(ACTIVE_DATASET_KEY, key);
  } else {
    window.localStorage.removeItem(ACTIVE_DATASET_KEY);
  }
}

export async function getActiveDataset() {
  const activeKey = window.localStorage.getItem(ACTIVE_DATASET_KEY);
  if (!activeKey) {
    return null;
  }

  return getDataset(activeKey);
}

export async function saveDataset(dataset) {
  const normalizedDataset = normalizeDataset(dataset);
  const tracks = Array.isArray(normalizedDataset?.tracks) ? normalizedDataset.tracks : [];
  const genresByArtist = normalizeGenresByArtist(normalizedDataset?.genresByArtist);
  const record = {
    earliestTimestamp: tracks[0]?.timestamp || null,
    genresByArtist,
    latestTimestamp: tracks[tracks.length - 1]?.timestamp || null,
    savedAt: Date.now(),
    trackCount: tracks.length,
    tracks,
    username: normalizedDataset.username,
    usernameKey: normalizeKey(normalizedDataset.username),
  };

  const database = await openDatabase();
  const transaction = database.transaction(DATASET_STORE, 'readwrite');
  transaction.objectStore(DATASET_STORE).put(record);
  await awaitTransaction(transaction);
  setActiveDataset(dataset.username);
  return reviveDataset(record);
}

export async function getDataset(username) {
  const usernameKey = normalizeKey(username);
  if (!usernameKey) {
    return null;
  }

  const database = await openDatabase();
  const transaction = database.transaction(DATASET_STORE, 'readonly');
  const request = transaction.objectStore(DATASET_STORE).get(usernameKey);
  const result = await awaitRequest(request);
  await awaitTransaction(transaction);
  return reviveDataset(result);
}

export async function listDatasets() {
  const database = await openDatabase();
  const transaction = database.transaction(DATASET_STORE, 'readonly');
  const request = transaction.objectStore(DATASET_STORE).getAll();
  const results = await awaitRequest(request);
  await awaitTransaction(transaction);

  return results
    .map((record) => reviveDataset(record))
    .filter(Boolean)
    .sort((left, right) => right.savedAt - left.savedAt);
}

export async function saveArtistCloud(payload) {
  const user = `${payload?.user || payload?.username || ''}`.trim();
  const usernameKey = normalizeKey(user);
  if (!usernameKey) {
    return null;
  }

  const record = {
    payload: {
      artists: Array.isArray(payload?.artists) ? payload.artists : [],
      summary: payload?.summary || {},
      user,
    },
    savedAt: Date.now(),
    username: user,
    usernameKey,
  };

  const database = await openDatabase();
  const transaction = database.transaction(CLOUD_STORE, 'readwrite');
  transaction.objectStore(CLOUD_STORE).put(record);
  await awaitTransaction(transaction);
  return reviveArtistCloud(record);
}

export async function getArtistCloud(username) {
  const usernameKey = normalizeKey(username);
  if (!usernameKey) {
    return null;
  }

  const database = await openDatabase();
  const transaction = database.transaction(CLOUD_STORE, 'readonly');
  const request = transaction.objectStore(CLOUD_STORE).get(usernameKey);
  const result = await awaitRequest(request);
  await awaitTransaction(transaction);
  return reviveArtistCloud(result);
}

export async function deleteDataset(username) {
  const usernameKey = normalizeKey(username);
  if (!usernameKey) {
    return;
  }

  const database = await openDatabase();
  const transaction = database.transaction([DATASET_STORE, CLOUD_STORE], 'readwrite');
  transaction.objectStore(DATASET_STORE).delete(usernameKey);
  transaction.objectStore(CLOUD_STORE).delete(usernameKey);
  await awaitTransaction(transaction);

  if (window.localStorage.getItem(ACTIVE_DATASET_KEY) === usernameKey) {
    window.localStorage.removeItem(ACTIVE_DATASET_KEY);
  }
}

export async function getCachedArtistTags(artists) {
  const uniqueKeys = Array.from(new Set((artists || []).map(normalizeKey).filter(Boolean)));
  if (!uniqueKeys.length) {
    return {};
  }

  const database = await openDatabase();
  const transaction = database.transaction(TAG_STORE, 'readonly');
  const store = transaction.objectStore(TAG_STORE);
  const pending = uniqueKeys.map((key) => awaitRequest(store.get(key)));
  const records = await Promise.all(pending);
  await awaitTransaction(transaction);

  return Object.fromEntries(
    records
      .filter(Boolean)
      .map((record) => [normalizeKey(record.artist || record.artistKey), record]),
  );
}

export async function saveArtistTags(recordsByArtist) {
  const records = Object.values(recordsByArtist || {});
  if (!records.length) {
    return;
  }

  const database = await openDatabase();
  const transaction = database.transaction(TAG_STORE, 'readwrite');
  const store = transaction.objectStore(TAG_STORE);

  for (const record of records) {
    const normalizedRecord = normalizeGenreRecord(record);
    const artist = `${normalizedRecord.artist || ''}`.trim();
    const artistKey = normalizeKey(artist);
    if (!artistKey) {
      continue;
    }

    store.put({
      artist,
      artistKey,
      fetchedAt: normalizedRecord.fetchedAt || Date.now(),
      genre: normalizedRecord.genre,
      primaryTag: normalizedRecord.genre,
      tags: Array.isArray(normalizedRecord.tags) ? normalizedRecord.tags : [],
    });
  }

  await awaitTransaction(transaction);
}

export { normalizeKey };
