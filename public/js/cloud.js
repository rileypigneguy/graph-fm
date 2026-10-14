import { dateInputToEndTimestamp, timestampToDateInput, tracksInWindow } from './analytics.js';
import { getArtistCloud, getDataset, saveArtistCloud } from './storage.js';
import { applyGenreCorrection } from './corrections.js';

const d3Ref = window.d3;
const IS_STANDALONE_PAGE = window.location.pathname.endsWith('/cloud.html');

if (!d3Ref) {
  throw new Error('D3 failed to load.');
}

const CLUSTER_COLORS = [
  '#c5432b',
  '#717b56',
  '#6b7f8f',
  '#b98c40',
  '#906679',
  '#b75c3b',
  '#5a756c',
  '#9a855a',
  '#6d667a',
  '#8b9a6d',
  '#9d6a59',
  '#607e85',
];
const OTHER_CLUSTER_COLOR = '#9b9a8c';
const CLOUD_PAPER = '#f2efe7';
const CLOUD_INK = '#25251f';
const CLOUD_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const MAX_CLUSTER_LIMIT = 50;
const MAX_LINKS = 1400;
const MAX_LINKS_PER_NODE = 7;
const MAX_LABELS = 64;
const MIN_CLUSTER_ARTISTS = 4;
const MIN_LINK_SCORE = 0.58;
const BASELINE_PLAYCOUNT = 10;
const BASELINE_RADIUS = 2.6;
const MAX_ARTIST_LIMIT = 500;
const DEFAULT_ARTIST_LIMIT = 500;
const DEFAULT_CLUSTER_LIMIT = 15;
const COMPLETE_DATE_VALUE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const GENRE_FAMILY_RULES = [
  {
    key: 'hip-hop',
    name: 'Hip-hop',
    patterns: [
      /\bhip[ -]?hop\b/u,
      /\brap\b/u,
      /\btrap\b/u,
      /gangsta/u,
      /west coast/u,
      /east coast/u,
      /southern/u,
      /\bdrill\b/u,
      /boom bap/u,
      /abstract hip hop/u,
      /instrumental hip hop/u,
      /underground hip hop/u,
      /\bgrime\b/u,
    ],
  },
  {
    key: 'r-and-b-soul',
    name: 'R&B / Soul',
    patterns: [/\brnb\b/u, /rhythm and blues/u, /\bsoul\b/u, /\bfunk\b/u, /motown/u, /neo soul/u, /\bdisco\b/u],
  },
  {
    key: 'electronic',
    name: 'Electronic',
    patterns: [
      /\belectronic\b/u,
      /electronica/u,
      /\bhouse\b/u,
      /techno/u,
      /\bambient\b/u,
      /\bidm\b/u,
      /downtempo/u,
      /trip-hop/u,
      /drum and bass/u,
      /synth/u,
      /chillout/u,
      /dance/u,
    ],
  },
  {
    key: 'metal',
    name: 'Metal',
    patterns: [/\bmetal\b/u, /metalcore/u, /deathcore/u, /thrash/u, /doom/u, /black metal/u, /death metal/u, /prog metal/u],
  },
  {
    key: 'rock',
    name: 'Rock',
    patterns: [/\brock\b/u, /indie/u, /alternative/u, /\bpunk\b/u, /grunge/u, /shoegaze/u, /\bemo\b/u, /new wave/u],
  },
  {
    key: 'pop',
    name: 'Pop',
    patterns: [/\bpop\b/u, /dance pop/u, /electropop/u, /synthpop/u, /teen pop/u],
  },
  {
    key: 'jazz-blues',
    name: 'Jazz / Blues',
    patterns: [/\bjazz\b/u, /\bblues\b/u, /bebop/u, /fusion/u, /\bswing\b/u],
  },
  {
    key: 'folk-country',
    name: 'Folk / Country',
    patterns: [/\bfolk\b/u, /country/u, /americana/u, /bluegrass/u, /singer-songwriter/u, /\bacoustic\b/u],
  },
  {
    key: 'reggae',
    name: 'Reggae',
    patterns: [/\breggae\b/u, /\bdub\b/u, /dancehall/u, /\bska\b/u],
  },
];
const TAG_STOP_PATTERNS = [
  /^seen live$/u,
  /^favorites?$/u,
  /^favourites?$/u,
  /^my favorites?$/u,
  /^my favourites?$/u,
  /^albums i own$/u,
  /^artists i own$/u,
  /^owned$/u,
  /^wishlist$/u,
  /^under \d+ listeners$/u,
];

const state = {
  artistLimit: DEFAULT_ARTIST_LIMIT,
  clusterLimit: DEFAULT_CLUSTER_LIMIT,
  graph: null,
  isLoading: false,
  loadedUser: '',
  payload: null,
  selectedArtistId: '',
  selectedClusterKeys: [],
  rendered: null,
  requestId: 0,
  sourceDataset: null,
  windowFinishDate: '',
  windowStartDate: '',
};

const elements = {
  cloudContent: document.querySelector('#cloud-content'),
  cloudEmpty: document.querySelector('#cloud-empty'),
  cloudFrame: document.querySelector('#cloud-frame'),
  cloudLegend: document.querySelector('#cloud-legend'),
  cloudLoading: document.querySelector('#cloud-loading'),
  cloudMetaArtists: document.querySelector('#cloud-meta-artists'),
  cloudArtistLimit: document.querySelector('#cloud-artist-limit'),
  cloudArtistLimitValue: document.querySelector('#cloud-artist-limit-value'),
  cloudClusterLimit: document.querySelector('#cloud-cluster-limit'),
  cloudClusterLimitValue: document.querySelector('#cloud-cluster-limit-value'),
  cloudFinishDate: document.querySelector('#cloud-finish-date'),
  cloudMetaClusters: document.querySelector('#cloud-meta-clusters'),
  cloudMetaLinks: document.querySelector('#cloud-meta-links'),
  cloudMetaTag: document.querySelector('#cloud-meta-tag'),
  cloudStartDate: document.querySelector('#cloud-start-date'),
  cloudSelectionClose: document.querySelector('#cloud-selection-close'),
  cloudSelectionCluster: document.querySelector('#cloud-selection-cluster'),
  cloudSelectionLink: document.querySelector('#cloud-selection-link'),
  cloudSelectionLinks: document.querySelector('#cloud-selection-links'),
  cloudSelectionMeta: document.querySelector('#cloud-selection-meta'),
  cloudSelectionName: document.querySelector('#cloud-selection-name'),
  cloudSelectionPanel: document.querySelector('#cloud-selection-panel'),
  cloudSelectionTags: document.querySelector('#cloud-selection-tags'),
  cloudStatus: document.querySelector('#cloud-status'),
  cloudSummary: document.querySelector('#cloud-summary'),
  cloudSvg: document.querySelector('#cloud-svg'),
  cloudTooltip: document.querySelector('#cloud-tooltip'),
  form: document.querySelector('#cloud-form'),
  submit: document.querySelector('#cloud-submit'),
  username: document.querySelector('#cloud-username'),
};

function normalizeLabel(value, fallback = '') {
  const cleaned = `${value || ''}`.replace(/\s+/gu, ' ').trim();
  return cleaned || fallback;
}

function normalizeKey(value) {
  return normalizeLabel(value, '').toLowerCase();
}

function selectedClusterKeySet(selectedKeys = state.selectedClusterKeys) {
  return new Set((selectedKeys || []).map((key) => normalizeKey(key)).filter(Boolean));
}

function retainSelectedClusterKeys(selectedKeys, clusters) {
  const allowedKeys = new Set((clusters || []).map((cluster) => normalizeKey(cluster.key)));
  return (selectedKeys || []).map((key) => normalizeKey(key)).filter((key) => allowedKeys.has(key));
}

function toggleSelectedClusterKey(clusterKey = '') {
  const normalizedClusterKey = normalizeKey(clusterKey);
  if (!normalizedClusterKey) {
    return;
  }

  const selectedKeys = selectedClusterKeySet();
  state.selectedClusterKeys = selectedKeys.has(normalizedClusterKey)
    ? state.selectedClusterKeys.filter((key) => normalizeKey(key) !== normalizedClusterKey)
    : [...state.selectedClusterKeys, normalizedClusterKey];
}

function dateInputToStartTimestamp(dateInput) {
  if (!dateInput) {
    return null;
  }

  const date = new Date(`${dateInput}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return Math.floor(date.getTime() / 1000);
}

function clampDateString(value, minimum, maximum) {
  if (!value) {
    return value;
  }

  if (minimum && value < minimum) {
    return minimum;
  }

  if (maximum && value > maximum) {
    return maximum;
  }

  return value;
}

function dateDigits(value) {
  return `${value || ''}`.replace(/\D/g, '').slice(0, 8);
}

function maskedDateDisplay(value) {
  const digits = dateDigits(value);
  if (!digits.length) {
    return '';
  }

  if (digits.length <= 2) {
    return digits;
  }

  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}`;
  }

  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
}

function dateControlValueToIso(controlOrValue) {
  const raw = typeof controlOrValue === 'string' ? controlOrValue : `${controlOrValue?.value || ''}`;
  const digits = dateDigits(raw);
  if (digits.length !== 8) {
    return '';
  }

  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4, 8);
  const iso = `${year}-${month}-${day}`;
  return isValidDateString(iso) ? iso : '';
}

function isoDateToDisplay(value) {
  if (!isValidDateString(value)) {
    return '';
  }

  const [yearText, monthText, dayText] = `${value}`.split('-');
  return `${dayText}/${monthText}/${yearText}`;
}

function dateCaretFromDigitCount(digitCount) {
  if (digitCount <= 2) {
    return digitCount;
  }

  if (digitCount <= 4) {
    return digitCount + 1;
  }

  return Math.min(digitCount + 2, 10);
}

function setDateControlDisplayValue(control, isoValue) {
  if (!control) {
    return;
  }

  control.value = isoValue ? isoDateToDisplay(isoValue) : '';
}

function syncDateInputMask(control) {
  if (!control) {
    return;
  }

  const selectionStart = control.selectionStart ?? `${control.value || ''}`.length;
  const digitsBeforeCaret = dateDigits(`${control.value || ''}`.slice(0, selectionStart)).length;
  const digits = dateDigits(control.value);
  control.value = maskedDateDisplay(digits);

  if (document.activeElement === control && control.setSelectionRange) {
    const caret = dateCaretFromDigitCount(Math.min(digitsBeforeCaret, digits.length));
    control.setSelectionRange(caret, caret);
  }
}

function prepareDateInputForEditing(control) {
  if (!control) {
    return;
  }

  if (control.setSelectionRange) {
    const caret = `${control.value || ''}`.length;
    control.setSelectionRange(caret, caret);
  }
}

function isValidDateString(value) {
  const text = `${value || ''}`;
  if (!COMPLETE_DATE_VALUE_PATTERN.test(text)) {
    return false;
  }

  const [yearText, monthText, dayText] = text.split('-');
  const year = Number.parseInt(yearText, 10);
  const month = Number.parseInt(monthText, 10);
  const day = Number.parseInt(dayText, 10);
  const candidate = new Date(Date.UTC(year, month - 1, day));

  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(Number(value || 0));
}

function artistLimitMaximum(totalArtists) {
  return Math.min(MAX_ARTIST_LIMIT, Math.max(0, Number(totalArtists) || 0));
}

function totalArtistsInPayload(payload) {
  const total = Number(payload?.summary?.totalArtists);
  if (Number.isFinite(total) && total > 0) {
    return Math.max(total, Array.isArray(payload?.artists) ? payload.artists.length : 0);
  }

  return Array.isArray(payload?.artists) ? payload.artists.length : 0;
}

function clampArtistLimit(limit, totalArtists) {
  const total = artistLimitMaximum(totalArtists);
  if (!total) {
    return 0;
  }

  const numericLimit = Number(limit);
  if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
    return Math.min(DEFAULT_ARTIST_LIMIT, total);
  }

  return Math.min(Math.max(1, Math.round(numericLimit)), total);
}

function clampClusterLimit(limit) {
  const numericLimit = Number(limit);
  if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
    return DEFAULT_CLUSTER_LIMIT;
  }

  return Math.min(Math.max(1, Math.round(numericLimit)), MAX_CLUSTER_LIMIT);
}

function updateArtistLimitControl(displayValue = state.artistLimit, totalArtists = totalArtistsInPayload(state.payload)) {
  if (elements.cloudArtistLimit) {
    const safeMax = Math.max(1, artistLimitMaximum(totalArtists) || 1);
    const safeValue = Math.max(1, clampArtistLimit(displayValue, safeMax) || 1);
    elements.cloudArtistLimit.min = '1';
    elements.cloudArtistLimit.max = `${safeMax}`;
    elements.cloudArtistLimit.value = `${safeValue}`;
    elements.cloudArtistLimit.disabled = state.isLoading || safeMax <= 1;
  }

  if (elements.cloudArtistLimitValue) {
    if (!totalArtists) {
      elements.cloudArtistLimitValue.textContent = '0';
    } else {
      elements.cloudArtistLimitValue.textContent = formatNumber(clampArtistLimit(displayValue, totalArtists));
    }
  }
}

function updateClusterLimitControl(displayValue = state.clusterLimit) {
  const safeValue = clampClusterLimit(displayValue);

  if (elements.cloudClusterLimit) {
    elements.cloudClusterLimit.min = '1';
    elements.cloudClusterLimit.max = `${MAX_CLUSTER_LIMIT}`;
    elements.cloudClusterLimit.value = `${safeValue}`;
    elements.cloudClusterLimit.disabled = state.isLoading || !state.payload;
  }

  if (elements.cloudClusterLimitValue) {
    elements.cloudClusterLimitValue.textContent = formatNumber(safeValue);
  }
}

function datasetDateBounds(dataset) {
  const tracks = Array.isArray(dataset?.tracks) ? dataset.tracks : [];
  if (!tracks.length) {
    return null;
  }

  return {
    latest: timestampToDateInput(tracks[tracks.length - 1].timestamp),
    earliest: timestampToDateInput(tracks[0].timestamp),
  };
}

function clearWindowControls() {
  state.windowStartDate = '';
  state.windowFinishDate = '';

  if (elements.cloudStartDate) {
    setDateControlDisplayValue(elements.cloudStartDate, '');
    elements.cloudStartDate.min = '';
    elements.cloudStartDate.max = '';
    elements.cloudStartDate.disabled = true;
  }

  if (elements.cloudFinishDate) {
    setDateControlDisplayValue(elements.cloudFinishDate, '');
    elements.cloudFinishDate.min = '';
    elements.cloudFinishDate.max = '';
    elements.cloudFinishDate.disabled = true;
  }
}

function normalizeWindowControls(changedField = '') {
  const bounds = datasetDateBounds(state.sourceDataset);
  if (!bounds) {
    clearWindowControls();
    return {
      finishTimestamp: null,
      startTimestamp: null,
    };
  }

  const requestedStart = clampDateString(
    dateControlValueToIso(elements.cloudStartDate) || state.windowStartDate || bounds.earliest,
    bounds.earliest,
    bounds.latest,
  ) || bounds.earliest;
  const requestedFinish = clampDateString(
    dateControlValueToIso(elements.cloudFinishDate) || state.windowFinishDate || bounds.latest,
    bounds.earliest,
    bounds.latest,
  ) || bounds.latest;

  let nextStart = requestedStart;
  let nextFinish = requestedFinish;

  if (nextStart > nextFinish) {
    if (changedField === 'start') {
      nextFinish = nextStart;
    } else if (changedField === 'finish') {
      nextStart = nextFinish;
    } else {
      nextStart = bounds.earliest;
      nextFinish = bounds.latest;
    }
  }

  state.windowStartDate = nextStart;
  state.windowFinishDate = nextFinish;

  if (elements.cloudStartDate) {
    elements.cloudStartDate.min = bounds.earliest;
    elements.cloudStartDate.max = bounds.latest;
    setDateControlDisplayValue(elements.cloudStartDate, nextStart);
    elements.cloudStartDate.disabled = state.isLoading;
  }

  if (elements.cloudFinishDate) {
    elements.cloudFinishDate.min = bounds.earliest;
    elements.cloudFinishDate.max = bounds.latest;
    setDateControlDisplayValue(elements.cloudFinishDate, nextFinish);
    elements.cloudFinishDate.disabled = state.isLoading;
  }

  return {
    finishTimestamp: dateInputToEndTimestamp(nextFinish),
    startTimestamp: dateInputToStartTimestamp(nextStart),
  };
}

function syncWindowControls(dataset, options = {}) {
  state.sourceDataset = dataset || null;

  if (!datasetDateBounds(state.sourceDataset)) {
    clearWindowControls();
    return {
      finishTimestamp: null,
      startTimestamp: null,
    };
  }

  const bounds = datasetDateBounds(state.sourceDataset);
  if (options.reset || !state.windowStartDate) {
    state.windowStartDate = bounds.earliest;
  }
  if (options.reset || !state.windowFinishDate) {
    state.windowFinishDate = bounds.latest;
  }

  return normalizeWindowControls();
}

function isFullDatasetWindow(dataset) {
  const bounds = datasetDateBounds(dataset);
  if (!bounds) {
    return false;
  }

  return state.windowStartDate === bounds.earliest && state.windowFinishDate === bounds.latest;
}

function escapeHtml(value) {
  return `${value || ''}`
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function makeEdgeId(left, right) {
  return left < right ? `${left}::${right}` : `${right}::${left}`;
}

function resolveNodeId(nodeRef) {
  return typeof nodeRef === 'string' ? nodeRef : nodeRef?.id || '';
}

function setStatus(message, tone = 'info') {
  elements.cloudStatus.textContent = message;
  elements.cloudStatus.classList.remove('info', 'success', 'warning', 'error');
  elements.cloudStatus.classList.add(tone);
}

function setLoading(isLoading) {
  state.isLoading = isLoading;
  if (elements.username) {
    elements.username.disabled = isLoading;
  }
  if (elements.submit) {
    elements.submit.disabled = isLoading;
  }
  if (elements.cloudStartDate) {
    elements.cloudStartDate.disabled = isLoading || !state.sourceDataset?.tracks?.length;
  }
  if (elements.cloudFinishDate) {
    elements.cloudFinishDate.disabled = isLoading || !state.sourceDataset?.tracks?.length;
  }
  elements.cloudLoading.classList.toggle('hidden', !isLoading);
  updateArtistLimitControl();
  updateClusterLimitControl();
}

function syncUrl(username) {
  if (!IS_STANDALONE_PAGE) {
    return;
  }

  const url = new URL(window.location.href);
  if (username) {
    url.searchParams.set('user', username);
  } else {
    url.searchParams.delete('user');
  }

  window.history.replaceState({}, '', url);
}

function isUsefulTag(tagKey) {
  if (!tagKey || tagKey === 'untagged') {
    return false;
  }

  return !TAG_STOP_PATTERNS.some((pattern) => pattern.test(tagKey));
}

function normalizeArtistTags(artist) {
  const tagsByKey = new Map();

  for (const rawTag of Array.isArray(artist?.tags) ? artist.tags : []) {
    const name = applyGenreCorrection(normalizeLabel(rawTag?.name, ''));
    const key = normalizeKey(name);
    if (!isUsefulTag(key)) {
      continue;
    }

    const count = Number(rawTag?.count || 0);
    const current = tagsByKey.get(key);

    if (!current || count > current.count) {
      tagsByKey.set(key, {
        count: Number.isFinite(count) && count > 0 ? count : 0,
        key,
        name,
      });
    }
  }

  if (!tagsByKey.size) {
    const primaryTag = applyGenreCorrection(normalizeLabel(artist?.primaryTag, ''));
    const primaryKey = normalizeKey(primaryTag);
    if (isUsefulTag(primaryKey)) {
      tagsByKey.set(primaryKey, {
        count: 1,
        key: primaryKey,
        name: primaryTag,
      });
    }
  }

  const sorted = [...tagsByKey.values()]
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name))
    .slice(0, 5);

  const maxCount = Math.max(sorted[0]?.count || 1, 1);

  return sorted.map((tag, index) => ({
    ...tag,
    strength: Math.max(0.22, tag.count / maxCount) * (1 - index * 0.06),
  }));
}

function lastFmArtistUrl(name) {
  const normalizedName = normalizeLabel(name, '');
  if (!normalizedName) {
    return '';
  }

  return `https://www.last.fm/music/${encodeURIComponent(normalizedName)}`;
}

function buildCloudPayloadFromDataset(dataset, options = {}) {
  const rawTracks = Array.isArray(dataset?.tracks) ? dataset.tracks : [];
  if (!rawTracks.length) {
    return null;
  }

  const tracks = tracksInWindow(rawTracks, options.startTimestamp, options.finishTimestamp);
  const genresByArtist = dataset?.genresByArtist || {};
  const artistCounts = new Map();

  for (const track of tracks) {
    const artistName = normalizeLabel(track?.artist, '');
    const artistKey = normalizeKey(artistName);
    if (!artistKey) {
      continue;
    }

    const current = artistCounts.get(artistKey);
    if (current) {
      current.playcount += 1;
      continue;
    }

    const record = genresByArtist?.[artistKey] || {};
    const tags = (Array.isArray(record?.tags) ? record.tags : [])
      .map((tag) => ({
        count: Math.max(0, Number(tag?.count || 0)),
        name: normalizeLabel(tag?.name, ''),
      }))
      .filter((tag) => tag.name);

    artistCounts.set(artistKey, {
      name: artistName,
      playcount: 1,
      primaryTag: normalizeLabel(record?.genre || record?.primaryTag || tags[0]?.name, 'Untagged'),
      tags,
      url: lastFmArtistUrl(artistName),
    });
  }

  const artists = [...artistCounts.values()]
    .sort((left, right) => right.playcount - left.playcount || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }))
    .map((artist, index) => ({
      ...artist,
      rank: index + 1,
    }));

  return {
    artists,
    summary: {
      scrobbleCount: tracks.length,
      totalArtists: artists.length,
    },
    user: normalizeLabel(dataset?.username, ''),
  };
}

async function resolveCloudSource(username, options = {}) {
  const normalizedUsername = normalizeLabel(username, '');
  const { dataset = null, payload = null } = options;

  if (Array.isArray(payload?.artists)) {
    await saveArtistCloud(payload);
    return {
      dataset: null,
      payload,
    };
  }

  if (dataset?.tracks?.length) {
    return {
      dataset,
      payload: null,
    };
  }

  const cachedDataset = await getDataset(normalizedUsername);
  if (cachedDataset?.tracks?.length) {
    return {
      dataset: cachedDataset,
      payload: null,
    };
  }

  const cachedPayload = await getArtistCloud(normalizedUsername);
  if (Array.isArray(cachedPayload?.artists)) {
    return {
      dataset: null,
      payload: cachedPayload,
    };
  }

  return {
    dataset: null,
    payload: null,
  };
}

function familyEntry(entries, key, name) {
  if (!entries.has(key)) {
    entries.set(key, {
      key,
      name,
      score: 0,
    });
  }

  return entries.get(key);
}

function inferGenreFamily(cluster) {
  const scores = new Map();
  const inputs = [
    [cluster.name, 3.2],
    ...cluster.topTags.map((tag) => [tag.name, 1 + tag.weight]),
  ];

  for (const [label, weight] of inputs) {
    const normalized = normalizeKey(label);
    if (!normalized) {
      continue;
    }

    for (const rule of GENRE_FAMILY_RULES) {
      if (!rule.patterns.some((pattern) => pattern.test(normalized))) {
        continue;
      }

      familyEntry(scores, rule.key, rule.name).score += weight;
    }
  }

  const ranked = [...scores.values()].sort((left, right) => right.score - left.score || left.name.localeCompare(right.name));
  if (ranked.length) {
    return ranked[0];
  }

  return {
    key: normalizeKey(cluster.name) || 'other',
    name: cluster.name || 'Other',
    score: 0,
  };
}

function buildFamilyLayout(clusters, width, height) {
  const familiesByKey = new Map();

  for (const cluster of clusters) {
    const existing = familiesByKey.get(cluster.familyKey) || {
      clusters: [],
      key: cluster.familyKey,
      name: cluster.familyName,
      totalArtists: 0,
      totalPlaycount: 0,
    };

    existing.clusters.push(cluster);
    existing.totalArtists += cluster.artistCount;
    existing.totalPlaycount += cluster.totalPlaycount;
    familiesByKey.set(cluster.familyKey, existing);
  }

  const families = [...familiesByKey.values()].sort(
    (left, right) =>
      right.totalPlaycount - left.totalPlaycount ||
      right.totalArtists - left.totalArtists ||
      left.name.localeCompare(right.name),
  );

  const familyRadiusX = families.length > 1 ? width * 0.31 : 0;
  const familyRadiusY = families.length > 1 ? height * 0.24 : 0;
  const clusterCenters = new Map();
  const familyCenters = new Map();

  for (const [familyIndex, family] of families.entries()) {
    const angle = -Math.PI / 2 + (familyIndex / Math.max(families.length, 1)) * Math.PI * 2;
    const familyCenter = {
      x: width / 2 + Math.cos(angle) * familyRadiusX,
      y: height / 2 + Math.sin(angle) * familyRadiusY,
    };

    familyCenters.set(family.key, familyCenter);

    const localClusters = [...family.clusters].sort(
      (left, right) =>
        right.totalPlaycount - left.totalPlaycount ||
        right.artistCount - left.artistCount ||
        left.name.localeCompare(right.name),
    );

    if (localClusters.length === 1) {
      clusterCenters.set(localClusters[0].key, familyCenter);
      continue;
    }

    const localRadiusX = Math.min(120, 26 + localClusters.length * 18);
    const localRadiusY = Math.min(92, 20 + localClusters.length * 12);

    for (const [clusterIndex, cluster] of localClusters.entries()) {
      const clusterAngle = -Math.PI / 2 + (clusterIndex / localClusters.length) * Math.PI * 2;
      clusterCenters.set(cluster.key, {
        x: familyCenter.x + Math.cos(clusterAngle) * localRadiusX,
        y: familyCenter.y + Math.sin(clusterAngle) * localRadiusY,
      });
    }
  }

  return {
    clusterCenters,
    familyCenters,
  };
}

function buildGraphModel(payload, options = {}) {
  const maxClusters = clampClusterLimit(options.clusterLimit);
  const allArtists = Array.isArray(payload?.artists) ? payload.artists : [];
  const totalAvailableArtists = totalArtistsInPayload(payload);
  const limitedArtists = allArtists.slice(0, clampArtistLimit(options.artistLimit, totalAvailableArtists) || totalAvailableArtists);
  const sourceArtists = limitedArtists;
  const baseNodes = sourceArtists
    .map((artist, index) => {
      const name = normalizeLabel(artist?.name, '');
      const id = normalizeKey(artist?.id || name);
      if (!name || !id) {
        return null;
      }

      const tags = normalizeArtistTags(artist);

      return {
        clusterKey: 'other',
        clusterName: 'Other',
        color: OTHER_CLUSTER_COLOR,
        id,
        labelVisible: index < MAX_LABELS,
        name,
        playcount: Math.max(0, Number(artist?.playcount || 0)),
        primaryTag: normalizeLabel(artist?.primaryTag, 'Untagged'),
        rank: Math.max(1, Number(artist?.rank || index + 1)),
        tagWeights: new Map(tags.map((tag) => [tag.key, tag.strength])),
        tags,
        url: normalizeLabel(artist?.url, ''),
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.rank - right.rank || right.playcount - left.playcount || left.name.localeCompare(right.name));

  if (!baseNodes.length) {
    return {
      clusters: [],
      leadTag: '',
      links: [],
      neighbors: new Map(),
      nodes: [],
      summary: {
        clusters: 0,
        displayedArtists: 0,
        leadTag: '',
        links: 0,
        totalArtists: totalAvailableArtists,
      },
    };
  }

  const tagStats = new Map();

  for (const artist of baseNodes) {
    const seen = new Set();
    for (const tag of artist.tags) {
      if (seen.has(tag.key)) {
        continue;
      }

      seen.add(tag.key);
      const current = tagStats.get(tag.key) || {
        artistCount: 0,
        key: tag.key,
        name: tag.name,
        totalPlaycount: 0,
      };

      current.artistCount += 1;
      current.totalPlaycount += artist.playcount;
      tagStats.set(tag.key, current);
    }
  }

  const clusterSeeds = [...tagStats.values()]
    .filter((tag) => tag.artistCount >= MIN_CLUSTER_ARTISTS)
    .sort(
      (left, right) =>
        right.totalPlaycount - left.totalPlaycount ||
        right.artistCount - left.artistCount ||
        left.name.localeCompare(right.name),
    )
    .slice(0, Math.max(maxClusters - 1, 0));

  const clusterSeedKeys = new Set(clusterSeeds.map((tag) => tag.key));
  const clustersByKey = new Map(
    clusterSeeds.map((tag) => [
      tag.key,
      {
        artistCount: 0,
        familyKey: '',
        familyName: '',
        color: '',
        key: tag.key,
        name: tag.name,
        tagTotals: new Map(),
        topTags: [],
        totalPlaycount: 0,
      },
    ]),
  );

  for (const artist of baseNodes) {
    const matchingClusterTag = artist.tags.find((tag) => clusterSeedKeys.has(tag.key));
    const clusterKey = matchingClusterTag?.key || 'other';
    const cluster = clustersByKey.get(clusterKey) || {
      artistCount: 0,
      familyKey: '',
      familyName: '',
      color: '',
      key: 'other',
      name: 'Other',
      tagTotals: new Map(),
      topTags: [],
      totalPlaycount: 0,
    };

    cluster.artistCount += 1;
    cluster.totalPlaycount += artist.playcount;
    for (const tag of artist.tags) {
      const existingTag = cluster.tagTotals.get(tag.key) || {
        key: tag.key,
        name: tag.name,
        weight: 0,
      };

      existingTag.weight += tag.strength * Math.log1p(Math.max(artist.playcount, 1));
      cluster.tagTotals.set(tag.key, existingTag);
    }
    clustersByKey.set(clusterKey, cluster);

    artist.clusterKey = clusterKey;
    artist.clusterName = cluster.name;
  }

  const clusters = [...clustersByKey.values()]
    .filter((cluster) => cluster.artistCount > 0)
    .sort(
      (left, right) =>
        right.totalPlaycount - left.totalPlaycount ||
        right.artistCount - left.artistCount ||
        left.name.localeCompare(right.name),
    );

  for (const cluster of clusters) {
    cluster.topTags = [...cluster.tagTotals.values()]
      .sort((left, right) => right.weight - left.weight || left.name.localeCompare(right.name))
      .slice(0, 10);

    const family = inferGenreFamily(cluster);
    cluster.familyKey = family.key;
    cluster.familyName = family.name;
  }

  for (const [index, cluster] of clusters.entries()) {
    cluster.color = cluster.key === 'other' ? OTHER_CLUSTER_COLOR : CLUSTER_COLORS[index % CLUSTER_COLORS.length];
  }

  const colorByCluster = new Map(clusters.map((cluster) => [cluster.key, cluster.color]));
  for (const artist of baseNodes) {
    artist.color = colorByCluster.get(artist.clusterKey) || OTHER_CLUSTER_COLOR;
    artist.radius = Math.max(2.2, BASELINE_RADIUS * Math.sqrt(Math.max(artist.playcount, 1) / BASELINE_PLAYCOUNT));
  }

  const tagStatsByKey = new Map(tagStats);
  const candidateLinks = [];
  const bestLinkByNode = new Map(baseNodes.map((node) => [node.id, null]));

  for (let leftIndex = 0; leftIndex < baseNodes.length; leftIndex += 1) {
    const left = baseNodes[leftIndex];

    for (let rightIndex = leftIndex + 1; rightIndex < baseNodes.length; rightIndex += 1) {
      const right = baseNodes[rightIndex];
      const smaller = left.tags.length <= right.tags.length ? left : right;
      const largerWeights = smaller === left ? right.tagWeights : left.tagWeights;
      const sharedTags = [];
      let score = 0;

      for (const tag of smaller.tags) {
        const otherStrength = largerWeights.get(tag.key);
        if (!otherStrength) {
          continue;
        }

        const tagStat = tagStatsByKey.get(tag.key);
        const rarity = tagStat ? Math.log1p(baseNodes.length / Math.max(tagStat.artistCount, 1)) : 1;
        const contribution = Math.min(tag.strength, otherStrength) * rarity;
        if (contribution <= 0) {
          continue;
        }

        score += contribution;
        sharedTags.push({
          name: tag.name,
          score: contribution,
        });
      }

      if (!sharedTags.length) {
        continue;
      }

      if (left.clusterKey === right.clusterKey && left.clusterKey !== 'other') {
        score += 0.2;
      }

      if (sharedTags.length > 1) {
        score += (sharedTags.length - 1) * 0.08;
      }

      const link = {
        id: makeEdgeId(left.id, right.id),
        sharedTags: sharedTags
          .sort((first, second) => second.score - first.score || first.name.localeCompare(second.name))
          .slice(0, 3)
          .map((tag) => tag.name),
        source: left.id,
        target: right.id,
        weight: score,
      };

      if (!bestLinkByNode.get(left.id) || bestLinkByNode.get(left.id).weight < link.weight) {
        bestLinkByNode.set(left.id, link);
      }

      if (!bestLinkByNode.get(right.id) || bestLinkByNode.get(right.id).weight < link.weight) {
        bestLinkByNode.set(right.id, link);
      }

      if (score < MIN_LINK_SCORE) {
        continue;
      }

      candidateLinks.push(link);
    }
  }

  candidateLinks.sort((left, right) => right.weight - left.weight || left.id.localeCompare(right.id));

  const selectedLinks = [];
  const selectedKeys = new Set();
  const degreeByNode = new Map(baseNodes.map((node) => [node.id, 0]));

  for (const link of candidateLinks) {
    if (selectedLinks.length >= MAX_LINKS) {
      break;
    }

    const sourceId = resolveNodeId(link.source);
    const targetId = resolveNodeId(link.target);

    if ((degreeByNode.get(sourceId) || 0) >= MAX_LINKS_PER_NODE) {
      continue;
    }

    if ((degreeByNode.get(targetId) || 0) >= MAX_LINKS_PER_NODE) {
      continue;
    }

    selectedLinks.push(link);
    selectedKeys.add(link.id);
    degreeByNode.set(sourceId, (degreeByNode.get(sourceId) || 0) + 1);
    degreeByNode.set(targetId, (degreeByNode.get(targetId) || 0) + 1);
  }

  for (const node of baseNodes) {
    if ((degreeByNode.get(node.id) || 0) > 0 || selectedLinks.length >= MAX_LINKS) {
      continue;
    }

    const bestLink = bestLinkByNode.get(node.id);
    if (!bestLink || selectedKeys.has(bestLink.id)) {
      continue;
    }

    const sourceId = resolveNodeId(bestLink.source);
    const targetId = resolveNodeId(bestLink.target);

    if ((degreeByNode.get(sourceId) || 0) >= MAX_LINKS_PER_NODE + 2) {
      continue;
    }

    if ((degreeByNode.get(targetId) || 0) >= MAX_LINKS_PER_NODE + 2) {
      continue;
    }

    selectedLinks.push(bestLink);
    selectedKeys.add(bestLink.id);
    degreeByNode.set(sourceId, (degreeByNode.get(sourceId) || 0) + 1);
    degreeByNode.set(targetId, (degreeByNode.get(targetId) || 0) + 1);
  }

  const weightExtent = d3Ref.extent(selectedLinks, (link) => link.weight);
  const minWeight = Number(weightExtent[0] || 0);
  const maxWeight = Number(weightExtent[1] || minWeight + 1);
  const normalizeWeight =
    maxWeight > minWeight
      ? (weight) => (weight - minWeight) / (maxWeight - minWeight)
      : () => 0.5;

  for (const link of selectedLinks) {
    link.normalizedWeight = normalizeWeight(link.weight);
  }

  const nodeById = new Map(baseNodes.map((node) => [node.id, node]));
  const neighbors = new Map(baseNodes.map((node) => [node.id, []]));

  for (const link of selectedLinks) {
    const sourceNode = nodeById.get(resolveNodeId(link.source));
    const targetNode = nodeById.get(resolveNodeId(link.target));
    if (!sourceNode || !targetNode) {
      continue;
    }

    neighbors.get(sourceNode.id).push({
      color: targetNode.color,
      id: targetNode.id,
      name: targetNode.name,
      playcount: targetNode.playcount,
      rank: targetNode.rank,
      sharedTags: link.sharedTags,
      url: targetNode.url,
      weight: link.weight,
    });

    neighbors.get(targetNode.id).push({
      color: sourceNode.color,
      id: sourceNode.id,
      name: sourceNode.name,
      playcount: sourceNode.playcount,
      rank: sourceNode.rank,
      sharedTags: link.sharedTags,
      url: sourceNode.url,
      weight: link.weight,
    });
  }

  for (const relatedArtists of neighbors.values()) {
    relatedArtists.sort((left, right) => right.weight - left.weight || left.name.localeCompare(right.name));
  }

  const leadTag = clusters[0]?.name || payload?.summary?.topTags?.[0]?.name || '';

  return {
    clusters,
    leadTag,
    links: selectedLinks,
    neighbors,
    nodes: baseNodes,
    summary: {
      clusters: clusters.length,
      displayedArtists: baseNodes.length,
      leadTag,
      links: selectedLinks.length,
      totalArtists: totalAvailableArtists,
    },
  };
}

function renderMeta() {
  const summary = currentVisibleGraph()?.summary;

  const displayedArtists = Number(summary?.displayedArtists || 0);
  const totalArtists = Number(summary?.totalArtists || 0);
  elements.cloudMetaArtists.textContent =
    totalArtists > displayedArtists && displayedArtists > 0
      ? `${formatNumber(displayedArtists)} / ${formatNumber(totalArtists)}`
      : formatNumber(totalArtists || displayedArtists || 0);
  elements.cloudMetaLinks.textContent = formatNumber(summary?.links || 0);
  elements.cloudMetaClusters.textContent = formatNumber(summary?.clusters || 0);
  elements.cloudMetaTag.textContent = summary?.leadTag || '-';
}

function renderLegend() {
  const clusters = state.graph?.clusters || [];
  const selectedKeys = selectedClusterKeySet();
  elements.cloudLegend.innerHTML = '';

  for (const cluster of clusters) {
    const chip = document.createElement('button');
    const isActive = selectedKeys.has(cluster.key);
    const isInactive = selectedKeys.size > 0 && !isActive;

    chip.type = 'button';
    chip.className = 'legend-chip legend-chip--interactive';
    chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    chip.title = isActive ? `Remove ${cluster.name} filter` : `Filter to ${cluster.name}`;
    if (isActive) {
      chip.classList.add('legend-chip--active');
    }
    if (isInactive) {
      chip.classList.add('legend-chip--inactive');
    }
    chip.addEventListener('click', () => {
      toggleSelectedClusterKey(cluster.key);
      setSelectedArtist('');
      hideTooltip();
      renderState();
    });

    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.background = cluster.color;

    chip.append(swatch, document.createTextNode(`${cluster.name} (${formatNumber(cluster.artistCount)})`));
    elements.cloudLegend.append(chip);
  }
}

function resetArtistLimit(totalArtists, forceDefault = false) {
  const maxLimit = artistLimitMaximum(totalArtists);
  if (!maxLimit) {
    state.artistLimit = 0;
    return;
  }

  state.artistLimit = forceDefault ? Math.min(DEFAULT_ARTIST_LIMIT, maxLimit) : clampArtistLimit(state.artistLimit, totalArtists);
}

function rebuildGraphFromPayload(options = {}) {
  const totalArtists = totalArtistsInPayload(state.payload);
  resetArtistLimit(totalArtists, options.resetLimit);
  if (options.resetClusterFilter) {
    state.selectedClusterKeys = [];
  }
  state.graph = buildGraphModel(state.payload, {
    artistLimit: state.artistLimit,
    clusterLimit: state.clusterLimit,
  });
  state.selectedClusterKeys = retainSelectedClusterKeys(state.selectedClusterKeys, state.graph?.clusters || []);
}

function currentVisibleGraph() {
  const graph = state.graph;
  if (!graph) {
    return null;
  }

  const selectedKeys = selectedClusterKeySet();
  if (!selectedKeys.size) {
    return graph;
  }

  const visibleClusters = graph.clusters.filter((cluster) => selectedKeys.has(cluster.key));
  const visibleNodes = graph.nodes.filter((node) => selectedKeys.has(node.clusterKey));
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));
  const visibleLinks = graph.links.filter((link) => {
    const sourceId = resolveNodeId(link.source);
    const targetId = resolveNodeId(link.target);
    return visibleNodeIds.has(sourceId) && visibleNodeIds.has(targetId);
  });
  const nodeById = new Map(visibleNodes.map((node) => [node.id, node]));
  const neighbors = new Map(visibleNodes.map((node) => [node.id, []]));

  for (const link of visibleLinks) {
    const sourceNode = nodeById.get(resolveNodeId(link.source));
    const targetNode = nodeById.get(resolveNodeId(link.target));
    if (!sourceNode || !targetNode) {
      continue;
    }

    neighbors.get(sourceNode.id).push({
      color: targetNode.color,
      id: targetNode.id,
      name: targetNode.name,
      playcount: targetNode.playcount,
      rank: targetNode.rank,
      sharedTags: link.sharedTags,
      url: targetNode.url,
      weight: link.weight,
    });

    neighbors.get(targetNode.id).push({
      color: sourceNode.color,
      id: sourceNode.id,
      name: sourceNode.name,
      playcount: sourceNode.playcount,
      rank: sourceNode.rank,
      sharedTags: link.sharedTags,
      url: sourceNode.url,
      weight: link.weight,
    });
  }

  for (const relatedArtists of neighbors.values()) {
    relatedArtists.sort((left, right) => right.weight - left.weight || left.name.localeCompare(right.name));
  }

  return {
    ...graph,
    clusters: visibleClusters,
    leadTag: visibleClusters[0]?.name || graph.leadTag || graph.summary?.leadTag || '',
    links: visibleLinks,
    neighbors,
    nodes: visibleNodes,
    summary: {
      ...graph.summary,
      clusters: visibleClusters.length,
      displayedArtists: visibleNodes.length,
      leadTag: visibleClusters[0]?.name || graph.summary?.leadTag || '',
      links: visibleLinks.length,
    },
  };
}

function rebuildCloudForWindow(changedField = '') {
  if (!state.sourceDataset?.tracks?.length) {
    return;
  }

  const windowOptions = normalizeWindowControls(changedField);
  state.selectedArtistId = '';
  state.payload = buildCloudPayloadFromDataset(state.sourceDataset, windowOptions);
  rebuildGraphFromPayload();
  renderState();

  const activeUser = state.sourceDataset?.username || state.loadedUser || 'this user';
  if (!state.graph?.nodes?.length) {
    setStatus(`No scrobbles fall inside the selected cloud window for ${activeUser}.`, 'warning');
    return;
  }

  setStatus(`Updated the cloud window for ${activeUser}.`, 'info');
}

function isCompleteDateControlValue(control) {
  return Boolean(dateControlValueToIso(control));
}

function restoreWindowControlValue(changedField = '') {
  const control = changedField === 'finish' ? elements.cloudFinishDate : elements.cloudStartDate;
  const fallbackValue = changedField === 'finish' ? state.windowFinishDate : state.windowStartDate;
  if (!control) {
    return;
  }

  const currentIso = dateControlValueToIso(control);
  if (currentIso) {
    setDateControlDisplayValue(control, currentIso);
    return;
  }

  setDateControlDisplayValue(control, fallbackValue);
}

function tryCommitWindowControl(changedField = '') {
  const control = changedField === 'finish' ? elements.cloudFinishDate : elements.cloudStartDate;
  if (!control || !state.sourceDataset?.tracks?.length) {
    return;
  }

  if (!isCompleteDateControlValue(control)) {
    return;
  }

  rebuildCloudForWindow(changedField);
}

function wireMaskedDateControl(control, options = {}) {
  if (!control) {
    return;
  }

  const { onChange = null, onBlur = null } = options;
  control.addEventListener('focus', () => {
    prepareDateInputForEditing(control);
  });
  control.addEventListener('keydown', (event) => {
    if (event.key !== 'Backspace' && event.key !== 'Delete') {
      return;
    }

    const start = control.selectionStart ?? 0;
    const end = control.selectionEnd ?? start;
    if (start !== end) {
      return;
    }

    const digits = dateDigits(control.value);
    const digitIndex = dateDigits(`${control.value || ''}`.slice(0, start)).length;

    if (event.key === 'Backspace') {
      if (digitIndex <= 0) {
        return;
      }

      event.preventDefault();
      const nextDigits = `${digits.slice(0, digitIndex - 1)}${digits.slice(digitIndex)}`;
      control.value = maskedDateDisplay(nextDigits);
      if (control.setSelectionRange) {
        const caret = dateCaretFromDigitCount(digitIndex - 1);
        control.setSelectionRange(caret, caret);
      }
      return;
    }

    if (digitIndex >= digits.length) {
      return;
    }

    event.preventDefault();
    const nextDigits = `${digits.slice(0, digitIndex)}${digits.slice(digitIndex + 1)}`;
    control.value = maskedDateDisplay(nextDigits);
    if (control.setSelectionRange) {
      const caret = dateCaretFromDigitCount(digitIndex);
      control.setSelectionRange(caret, caret);
    }
  });
  control.addEventListener('input', () => {
    syncDateInputMask(control);
  });
  if (onChange) {
    control.addEventListener('change', onChange);
  }
  if (onBlur) {
    control.addEventListener('blur', onBlur);
  }
}

function tooltipTagsMarkup(node) {
  const tags = node.tags.length ? node.tags.slice(0, 5).map((tag) => tag.name) : ['Untagged'];
  return tags.map((tag) => `<span class="cloud-tooltip-pill">${escapeHtml(tag)}</span>`).join('');
}

function selectionTagsMarkup(node) {
  const tags = node.tags.length ? node.tags.slice(0, 6).map((tag) => tag.name) : ['Untagged'];
  return tags.map((tag) => `<span class="tag-pill">${escapeHtml(tag)}</span>`).join('');
}

function selectionConnectionsMarkup(node, graph = state.rendered?.graph || currentVisibleGraph()) {
  const relatedArtists = graph?.neighbors?.get(node.id) || [];
  if (!relatedArtists.length) {
    return '<p class="cloud-related-empty">No retained similarity links for this artist in the current cloud.</p>';
  }

  return relatedArtists
    .slice(0, 8)
    .map((artist) => {
      const relatedMeta = [
        Number.isFinite(artist.rank) ? `#${formatNumber(artist.rank)} overall` : '',
        Number.isFinite(artist.playcount) ? `${formatNumber(artist.playcount)} plays` : '',
      ]
        .filter(Boolean)
        .join(' • ');
      const sharedTags = artist.sharedTags.length ? artist.sharedTags.join(' • ') : 'Shared tag overlap';

      return `
        <article class="cloud-related-item">
          <div class="cloud-related-head">
            <div class="cloud-related-title">
              <strong>${escapeHtml(artist.name)}</strong>
              <span>${escapeHtml(relatedMeta || 'Connected artist')}</span>
            </div>
          </div>
          <p class="cloud-related-meta">${escapeHtml(sharedTags)}</p>
        </article>
      `;
    })
    .join('');
}

function renderSelectionPanel() {
  const panel = elements.cloudSelectionPanel;
  if (!panel) {
    return;
  }

  const selectedArtistId = normalizeKey(state.selectedArtistId);
  const graph = state.rendered?.graph || currentVisibleGraph();
  const node = graph?.nodes?.find((entry) => entry.id === selectedArtistId) || null;

  if (!node) {
    panel.classList.add('hidden');
    panel.setAttribute('aria-hidden', 'true');
    if (elements.cloudSelectionLinks) {
      elements.cloudSelectionLinks.innerHTML = '';
    }
    if (elements.cloudSelectionTags) {
      elements.cloudSelectionTags.innerHTML = '';
    }
    if (elements.cloudSelectionLink) {
      elements.cloudSelectionLink.classList.add('hidden');
      elements.cloudSelectionLink.removeAttribute('href');
    }
    return;
  }

  const relatedArtists = graph?.neighbors?.get(node.id) || [];

  if (elements.cloudSelectionCluster) {
    elements.cloudSelectionCluster.textContent = node.clusterName;
    elements.cloudSelectionCluster.style.color = node.color;
  }

  if (elements.cloudSelectionName) {
    elements.cloudSelectionName.textContent = node.name;
  }

  if (elements.cloudSelectionMeta) {
    const summaryParts = [
      `#${formatNumber(node.rank)} overall`,
      `${formatNumber(node.playcount)} plays`,
      `${formatNumber(relatedArtists.length)} connection${relatedArtists.length === 1 ? '' : 's'}`,
    ];
    elements.cloudSelectionMeta.textContent = summaryParts.join(' • ');
  }

  if (elements.cloudSelectionTags) {
    elements.cloudSelectionTags.innerHTML = selectionTagsMarkup(node);
  }

  if (elements.cloudSelectionLinks) {
    elements.cloudSelectionLinks.innerHTML = selectionConnectionsMarkup(node, graph);
  }

  if (elements.cloudSelectionLink) {
    const url = node.url || lastFmArtistUrl(node.name);
    if (url) {
      elements.cloudSelectionLink.href = url;
      elements.cloudSelectionLink.classList.remove('hidden');
    } else {
      elements.cloudSelectionLink.classList.add('hidden');
      elements.cloudSelectionLink.removeAttribute('href');
    }
  }

  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
}

function hideTooltip() {
  elements.cloudTooltip.classList.add('hidden');
  elements.cloudTooltip.setAttribute('aria-hidden', 'true');
  elements.cloudTooltip.style.visibility = '';
}

function showTooltip(event, node) {
  const tooltip = elements.cloudTooltip;
  const frameBounds = elements.cloudFrame.getBoundingClientRect();
  const padding = 16;
  const cursorOffset = 18;
  const maxWidth = Math.max(140, Math.floor(frameBounds.width - padding * 2));
  const preferredWidth = Math.min(360, Math.max(260, Math.round(frameBounds.width * 0.34)));
  const tooltipWidth = Math.min(preferredWidth, maxWidth);

  tooltip.innerHTML = `
    <div class="cloud-tooltip-head">
      <strong>${escapeHtml(node.name)}</strong>
      <span class="cloud-tooltip-cluster" style="color:${escapeHtml(node.color)}">${escapeHtml(node.clusterName)}</span>
    </div>
    <span class="cloud-tooltip-meta">#${formatNumber(node.rank)} overall • ${formatNumber(node.playcount)} plays</span>
    <div class="cloud-tooltip-tags">${tooltipTagsMarkup(node)}</div>
  `;
  tooltip.style.width = `${tooltipWidth}px`;
  tooltip.style.maxWidth = `${maxWidth}px`;
  tooltip.style.left = `${padding}px`;
  tooltip.style.top = `${padding}px`;
  tooltip.style.visibility = 'hidden';
  tooltip.classList.remove('hidden');
  tooltip.setAttribute('aria-hidden', 'false');

  const tooltipBounds = tooltip.getBoundingClientRect();
  const relativeX = event.clientX - frameBounds.left;
  const relativeY = event.clientY - frameBounds.top;
  const placeLeft =
    frameBounds.width - relativeX - padding < tooltipBounds.width + cursorOffset &&
    relativeX - padding > frameBounds.width - relativeX - padding;
  const placeAbove =
    frameBounds.height - relativeY - padding < tooltipBounds.height + cursorOffset &&
    relativeY - padding > frameBounds.height - relativeY - padding;

  const left = placeLeft
    ? Math.max(padding, relativeX - tooltipBounds.width - cursorOffset)
    : Math.min(Math.max(padding, relativeX + cursorOffset), frameBounds.width - tooltipBounds.width - padding);
  const top = placeAbove
    ? Math.max(padding, relativeY - tooltipBounds.height - cursorOffset)
    : Math.min(Math.max(padding, relativeY + cursorOffset), frameBounds.height - tooltipBounds.height - padding);

  tooltip.dataset.horizontal = placeLeft ? 'left' : 'right';
  tooltip.dataset.vertical = placeAbove ? 'up' : 'down';
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  tooltip.style.visibility = '';
}

function applySelectionStyles() {
  const rendered = state.rendered;
  const graph = rendered?.graph;
  if (!rendered || !graph?.nodes?.length) {
    return;
  }

  const { labelSelection, linkSelection, nodeSelection } = rendered;
  const selectedArtistId = normalizeKey(state.selectedArtistId);

  if (!selectedArtistId) {
    linkSelection
      .attr('stroke-opacity', (link) => 0.1 + link.normalizedWeight * 0.26)
      .attr('stroke-width', (link) => 0.6 + link.normalizedWeight * 2.2);

    nodeSelection
      .attr('opacity', 0.95)
      .attr('stroke', CLOUD_PAPER)
      .attr('stroke-width', 1.5);

    labelSelection
      .attr('opacity', (node) => (node.labelVisible ? 0.9 : 0))
      .attr('font-weight', 600);

    return;
  }

  const connectedNodeIds = new Set([selectedArtistId]);
  const connectedLinkIds = new Set();

  for (const link of graph.links) {
    const sourceId = resolveNodeId(link.source);
    const targetId = resolveNodeId(link.target);
    if (sourceId !== selectedArtistId && targetId !== selectedArtistId) {
      continue;
    }

    connectedLinkIds.add(link.id);
    connectedNodeIds.add(sourceId);
    connectedNodeIds.add(targetId);
  }

  linkSelection
    .attr('stroke-opacity', (link) => (connectedLinkIds.has(link.id) ? 0.88 : 0.035))
    .attr('stroke-width', (link) =>
      connectedLinkIds.has(link.id) ? 1.3 + link.normalizedWeight * 3 : 0.45 + link.normalizedWeight * 0.7,
    );

  nodeSelection
    .attr('opacity', (node) => (connectedNodeIds.has(node.id) ? 1 : 0.14))
    .attr('stroke', (node) => (node.id === selectedArtistId ? CLOUD_INK : CLOUD_PAPER))
    .attr('stroke-width', (node) => {
      if (node.id === selectedArtistId) {
        return 2.8;
      }

      return connectedNodeIds.has(node.id) ? 1.9 : 1;
    });

  labelSelection
    .attr('opacity', (node) => (connectedNodeIds.has(node.id) ? 0.96 : 0.08))
    .attr('font-weight', (node) => (node.id === selectedArtistId ? 700 : 600));
}

function setSelectedArtist(artistId = '') {
  const normalizedArtistId = normalizeKey(artistId);
  const graph = state.rendered?.graph || currentVisibleGraph();
  const hasArtist = Boolean(graph?.nodes?.some((node) => node.id === normalizedArtistId));
  state.selectedArtistId = hasArtist ? normalizedArtistId : '';
  applySelectionStyles();
  renderSelectionPanel();
}

function renderGraph(graph = currentVisibleGraph()) {
  if (state.rendered?.simulation) {
    state.rendered.simulation.stop();
  }

  if (!graph?.nodes?.length) {
    state.rendered = null;
    d3Ref.select(elements.cloudSvg).selectAll('*').remove();
    hideTooltip();
    renderSelectionPanel();
    return;
  }

  const width = Math.max(720, Math.round(elements.cloudFrame.clientWidth || 960));
  const fullscreenHeight = fullscreenAwareCloudHeight();
  const height = Number.isFinite(fullscreenHeight) ? fullscreenHeight : width < 860 ? 560 : 760;
  const svg = d3Ref.select(elements.cloudSvg);

  svg.selectAll('*').remove();
  svg.attr('viewBox', `0 0 ${width} ${height}`);

  const backgroundLayer = svg.append('g');
  const graphLayer = svg.append('g');
  const clusterLayer = graphLayer.append('g').attr('class', 'cluster-layer');
  const linkLayer = graphLayer.append('g').attr('class', 'link-layer');
  const nodeLayer = graphLayer.append('g').attr('class', 'node-layer');
  const labelLayer = graphLayer.append('g').attr('class', 'label-layer');

  backgroundLayer
    .append('rect')
    .attr('width', width)
    .attr('height', height)
    .attr('fill', 'transparent')
    .on('click', () => {
      setSelectedArtist('');
      hideTooltip();
    });

  const { clusterCenters } = buildFamilyLayout(graph.clusters, width, height);

  clusterLayer
    .selectAll('text')
    .data(graph.clusters, (cluster) => cluster.key)
    .join('text')
    .attr('fill', (cluster) => cluster.color)
    .attr('font-family', CLOUD_FONT)
    .attr('font-size', 18)
    .attr('font-weight', 700)
    .attr('opacity', 0.34)
    .attr('text-anchor', 'middle')
    .style('cursor', 'pointer')
    .text((cluster) => cluster.name)
    .attr('x', (cluster) => clusterCenters.get(cluster.key)?.x || width / 2)
    .attr('y', (cluster) => clusterCenters.get(cluster.key)?.y || height / 2)
    .on('click', (event, cluster) => {
      event.stopPropagation();
      toggleSelectedClusterKey(cluster.key);
      setSelectedArtist('');
      hideTooltip();
      renderState();
    });

  const linkSelection = linkLayer
    .selectAll('line')
    .data(graph.links, (link) => link.id)
    .join('line')
    .attr('stroke', '#78796a')
    .attr('stroke-opacity', (link) => 0.1 + link.normalizedWeight * 0.26)
    .attr('stroke-width', (link) => 0.6 + link.normalizedWeight * 2.2)
    .attr('stroke-linecap', 'round');

  const nodeSelection = nodeLayer
    .selectAll('circle')
    .data(graph.nodes, (node) => node.id)
    .join('circle')
    .attr('fill', (node) => node.color)
    .attr('opacity', 0.95)
    .attr('r', (node) => node.radius)
    .attr('stroke', CLOUD_PAPER)
    .attr('stroke-width', 1.5)
    .style('cursor', 'pointer')
    .on('mouseenter', function handleMouseEnter(event, node) {
      showTooltip(event, node);
      d3Ref.select(this).raise();
    })
    .on('click', function handleClick(event, node) {
      if (event.defaultPrevented) {
        return;
      }

      event.stopPropagation();
      setSelectedArtist(state.selectedArtistId === node.id ? '' : node.id);
      showTooltip(event, node);
      d3Ref.select(this).raise();
    })
    .on('mousemove', (event, node) => {
      showTooltip(event, node);
    })
    .on('mouseleave', () => {
      hideTooltip();
    });

  const labelSelection = labelLayer
    .selectAll('text')
    .data(graph.nodes.filter((node) => node.labelVisible), (node) => node.id)
    .join('text')
    .attr('fill', CLOUD_INK)
    .attr('font-family', CLOUD_FONT)
    .attr('paint-order', 'stroke')
    .attr('stroke', CLOUD_PAPER)
    .attr('stroke-width', 3)
    .attr('stroke-linejoin', 'round')
    .attr('font-size', (node) => Math.max(11, Math.min(16, node.radius * 0.78)))
    .attr('font-weight', 600)
    .attr('opacity', (node) => (node.labelVisible ? 0.9 : 0))
    .attr('pointer-events', 'none')
    .attr('text-anchor', 'middle')
    .text((node) => node.name);

  const zoomBehavior = d3Ref
    .zoom()
    .scaleExtent([0.4, 4])
    .on('zoom', (event) => {
      graphLayer.attr('transform', event.transform);
    });

  svg.call(zoomBehavior);

  const dragBehavior = d3Ref
    .drag()
    .on('start', (event, node) => {
      if (!event.active) {
        simulation.alphaTarget(0.22).restart();
      }

      node.fx = node.x;
      node.fy = node.y;
    })
    .on('drag', (event, node) => {
      node.fx = event.x;
      node.fy = event.y;
    })
    .on('end', (event, node) => {
      if (!event.active) {
        simulation.alphaTarget(0);
      }

      node.fx = null;
      node.fy = null;
    });

  nodeSelection.call(dragBehavior);

  const simulation = d3Ref
    .forceSimulation(graph.nodes)
    .force(
      'link',
      d3Ref
        .forceLink(graph.links)
        .id((node) => node.id)
        .distance((link) => 14 + Math.pow(1 - link.normalizedWeight, 2) * 210)
        .strength((link) => 0.2 + link.normalizedWeight * 0.48),
    )
    .force('charge', d3Ref.forceManyBody().strength((node) => -(16 + node.radius * node.radius * 0.42)))
    .force('collision', d3Ref.forceCollide().radius((node) => node.radius + 3.5).strength(0.98))
    .force('center', d3Ref.forceCenter(width / 2, height / 2))
    .force(
      'x',
      d3Ref
        .forceX((node) => clusterCenters.get(node.clusterKey)?.x || width / 2)
        .strength((node) => (node.clusterKey === 'other' ? 0.03 : 0.11)),
    )
    .force(
      'y',
      d3Ref
        .forceY((node) => clusterCenters.get(node.clusterKey)?.y || height / 2)
        .strength((node) => (node.clusterKey === 'other' ? 0.03 : 0.11)),
    )
    .alpha(0.9)
    .alphaDecay(0.028)
    .velocityDecay(0.34)
    .on('tick', () => {
      linkSelection
        .attr('x1', (link) => link.source.x)
        .attr('y1', (link) => link.source.y)
        .attr('x2', (link) => link.target.x)
        .attr('y2', (link) => link.target.y);

      nodeSelection.attr('cx', (node) => node.x).attr('cy', (node) => node.y);

      labelSelection
        .attr('x', (node) => node.x)
        .attr('y', (node) => node.y - node.radius - 8);
    });

  state.rendered = {
    graph,
    labelSelection,
    linkSelection,
    nodeSelection,
    simulation,
  };

  if (!graph.nodes.some((node) => node.id === state.selectedArtistId)) {
    state.selectedArtistId = '';
  }

  applySelectionStyles();
  renderSelectionPanel();
}

function fullscreenAwareCloudHeight() {
  const fullscreenTarget = document.fullscreenElement || document.webkitFullscreenElement || null;
  if (!fullscreenTarget || fullscreenTarget !== elements.cloudFrame) {
    return null;
  }

  const targetRect = fullscreenTarget.getBoundingClientRect();
  const svgRect = elements.cloudSvg.getBoundingClientRect();
  const availableHeight = Math.floor(targetRect.height - Math.max(0, svgRect.top - targetRect.top) - 24);
  return Math.max(560, availableHeight);
}

function renderState() {
  const graph = currentVisibleGraph();
  const hasGraph = Boolean(graph?.nodes?.length);
  const scrobbleCount = Number(state.payload?.summary?.scrobbleCount || 0);

  elements.cloudEmpty.classList.toggle('hidden', hasGraph);
  elements.cloudContent.classList.toggle('hidden', !hasGraph);

  updateArtistLimitControl();
  updateClusterLimitControl();

  renderMeta();
  renderLegend();

  if (!hasGraph) {
    if (state.selectedClusterKeys.length && state.graph?.nodes?.length) {
      elements.cloudEmpty.textContent = 'No artists match the selected cluster filters.';
    } else if (state.sourceDataset?.tracks?.length && state.payload) {
      elements.cloudEmpty.textContent =
        scrobbleCount > 0
          ? 'No artists are available for the current cloud settings.'
          : 'No scrobbles fall inside the selected date window.';
    } else if (state.payload) {
      elements.cloudEmpty.textContent = 'No artists are available for the current cloud settings.';
    } else {
      elements.cloudEmpty.textContent = IS_STANDALONE_PAGE
        ? 'Build a cloud to see which artists live near each other in the same Last.fm tag neighborhoods.'
        : 'Load a user to see the cloud.';
    }

    elements.cloudSummary.textContent =
      'Bubble size follows playcount. Color groups artists by their strongest shared tag communities.';
    state.selectedArtistId = '';
    renderGraph(graph);
    return;
  }

  const filteredClusterCount = state.selectedClusterKeys.length;
  elements.cloudSummary.textContent = `Showing ${formatNumber(graph.summary.displayedArtists)} of ${formatNumber(
    graph.summary.totalArtists,
  )} artists from ${formatNumber(scrobbleCount)} scrobbles, with ${formatNumber(
    graph.summary.links,
  )} weighted similarity links across ${formatNumber(graph.summary.clusters)} tag-driven clusters.${filteredClusterCount ? ` Filtered to ${formatNumber(filteredClusterCount)} selected cluster${filteredClusterCount === 1 ? '' : 's'}.` : ''}`;
  renderGraph(graph);
}

async function buildCloud(username, options = {}) {
  const {
    focusInput = true,
    force = false,
    quiet = false,
    syncUrl: shouldSyncUrl = IS_STANDALONE_PAGE,
  } = options;
  const normalizedUsername = normalizeLabel(username, '');
  if (!normalizedUsername) {
    if (!quiet) {
      setStatus('Enter a Last.fm username first.', 'warning');
    }
    if (focusInput) {
      elements.username?.focus();
    }
    return null;
  }

  if (!force && state.loadedUser === normalizeKey(normalizedUsername) && state.graph?.nodes?.length) {
    if (elements.username) {
      elements.username.value = normalizedUsername;
    }
    renderState();
    return state.graph;
  }

  const requestId = state.requestId + 1;
  state.requestId = requestId;
  setLoading(true);
  if (!quiet) {
    setStatus(`Building the cloud for ${normalizedUsername}.`, 'info');
  }
  hideTooltip();

  try {
    const resolvedSource = await resolveCloudSource(normalizedUsername, options);
    if (requestId !== state.requestId) {
      return null;
    }

    if (!resolvedSource?.dataset && !resolvedSource?.payload) {
      state.payload = null;
      state.graph = null;
      state.loadedUser = '';
      state.selectedClusterKeys = [];
      state.sourceDataset = null;
      clearWindowControls();
      updateArtistLimitControl(0, 0);
      renderState();
      if (!quiet) {
        setStatus(`No stored cloud data found for ${normalizedUsername}. Load the user from Input first.`, 'warning');
      }
      return null;
    }

    const activeUser = resolvedSource.dataset?.username || resolvedSource.payload?.user || normalizedUsername;
    const nextUserKey = normalizeKey(activeUser);
    const shouldResetControls =
      nextUserKey !== state.loadedUser ||
      (resolvedSource.dataset?.tracks?.length ? isFullDatasetWindow(state.sourceDataset) : false);

    if (resolvedSource.dataset?.tracks?.length) {
      const windowOptions = syncWindowControls(resolvedSource.dataset, { reset: shouldResetControls });
      state.payload = buildCloudPayloadFromDataset(resolvedSource.dataset, windowOptions);
      if (state.payload && isFullDatasetWindow(resolvedSource.dataset)) {
        await saveArtistCloud(state.payload);
      }
    } else {
      state.sourceDataset = null;
      clearWindowControls();
      state.payload = resolvedSource.payload;
    }

    rebuildGraphFromPayload({
      resetClusterFilter: nextUserKey !== state.loadedUser,
      resetLimit: shouldResetControls,
    });
    state.loadedUser = nextUserKey;
    if (elements.username) {
      elements.username.value = activeUser;
    }
    if (shouldSyncUrl) {
      syncUrl(activeUser);
    }

    if (!quiet && !state.graph.nodes.length) {
      if (state.sourceDataset?.tracks?.length && Number(state.payload?.summary?.scrobbleCount || 0) <= 0) {
        setStatus(`No scrobbles fall inside the selected cloud window for ${activeUser}.`, 'warning');
      } else {
        setStatus(`No artists are available for ${activeUser} in the current cloud settings.`, 'warning');
      }
    } else if (!quiet) {
      setStatus(
        `Mapped ${formatNumber(state.graph.summary.totalArtists)} artists into ${formatNumber(
          state.graph.summary.clusters,
        )} clusters for ${activeUser}.`,
        'success',
      );
    }

    renderState();
    return state.graph;
  } catch (error) {
    if (requestId !== state.requestId) {
      return null;
    }

    state.payload = null;
    state.graph = null;
    state.loadedUser = '';
    state.sourceDataset = null;
    clearWindowControls();
    updateArtistLimitControl(0, 0);
    renderState();
    if (!quiet) {
      setStatus(error?.message || 'Unable to build the artist cloud.', 'error');
    }
  } finally {
    if (requestId === state.requestId) {
      setLoading(false);
    }
  }
}

function setUsernameValue(username) {
  if (elements.username) {
    elements.username.value = normalizeLabel(username, '');
  }
}

async function syncFromApp(username, options = {}) {
  const normalizedUsername = normalizeLabel(username, '');
  setUsernameValue(normalizedUsername);
  if (!normalizedUsername) {
    return null;
  }

  return buildCloud(normalizedUsername, {
    dataset: options.dataset || null,
    focusInput: false,
    force: options.force ?? false,
    payload: options.payload || null,
    quiet: false,
    syncUrl: false,
    ...options,
  });
}

if (elements.form) {
  elements.form.addEventListener('submit', (event) => {
    event.preventDefault();
    void buildCloud(elements.username?.value || '');
  });
}

wireMaskedDateControl(elements.cloudStartDate, {
  onBlur: () => {
    restoreWindowControlValue('start');
  },
  onChange: () => {
    tryCommitWindowControl('start');
  },
});

wireMaskedDateControl(elements.cloudFinishDate, {
  onBlur: () => {
    restoreWindowControlValue('finish');
  },
  onChange: () => {
    tryCommitWindowControl('finish');
  },
});

if (elements.cloudArtistLimit) {
  elements.cloudArtistLimit.addEventListener('input', () => {
    updateArtistLimitControl(Number(elements.cloudArtistLimit.value), totalArtistsInPayload(state.payload));
  });

  elements.cloudArtistLimit.addEventListener('change', () => {
    const totalArtists = totalArtistsInPayload(state.payload);
    if (!totalArtists || !state.payload) {
      updateArtistLimitControl(0, 0);
      return;
    }

    state.artistLimit = clampArtistLimit(elements.cloudArtistLimit.value, totalArtists);
    state.selectedArtistId = '';
    state.graph = buildGraphModel(state.payload, {
      artistLimit: state.artistLimit,
      clusterLimit: state.clusterLimit,
    });
    renderState();
  });
}

if (elements.cloudClusterLimit) {
  elements.cloudClusterLimit.addEventListener('input', () => {
    updateClusterLimitControl(Number(elements.cloudClusterLimit.value));
  });

  elements.cloudClusterLimit.addEventListener('change', () => {
    if (!state.payload) {
      updateClusterLimitControl(DEFAULT_CLUSTER_LIMIT);
      return;
    }

    state.clusterLimit = clampClusterLimit(elements.cloudClusterLimit.value);
    state.selectedArtistId = '';
    state.graph = buildGraphModel(state.payload, {
      artistLimit: state.artistLimit,
      clusterLimit: state.clusterLimit,
    });
    renderState();
  });
}

if (elements.cloudSelectionClose) {
  elements.cloudSelectionClose.addEventListener('click', () => {
    setSelectedArtist('');
    hideTooltip();
  });
}

let resizeTimer = null;
const resizeObserver = new ResizeObserver(() => {
  if (!state.graph?.nodes?.length) {
    return;
  }

  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    renderGraph();
  }, 100);
});

if (elements.cloudFrame) {
  resizeObserver.observe(elements.cloudFrame);
}

window.GraphFmCloud = {
  buildCloud,
  setUsername: setUsernameValue,
  syncFromApp,
};

const initialUser = normalizeLabel(new URL(window.location.href).searchParams.get('user'), '');
if (initialUser) {
  setUsernameValue(initialUser);
  void buildCloud(initialUser, { syncUrl: IS_STANDALONE_PAGE });
} else {
  renderState();
}
