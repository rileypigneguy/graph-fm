import { fetchArtistTags, fetchHealth, fetchScrobbleMeta, fetchScrobblePage } from './api.js';
import {
  buildComparison,
  buildFirstAchievers,
  buildGenreTimeline,
  buildListeningStats,
  buildTopItemsAnimation,
  buildTreemapTree,
  buildUniqued,
  dateInputToEndTimestamp,
  dedupeTracks,
  formatDate,
  formatNumber,
  formatRankMovement,
  genreForTrack,
  metricSeries,
  sortTracksAscending,
  timestampToDateInput,
  tracksInWindow,
} from './analytics.js?v=20261229';
import { renderBarChart, renderBarRaceChart, renderLegendChips, renderLineChart, renderRankGrowthChart, renderStackedAreaChart } from './charts.js?v=20261229';
import { normalizeDataset, normalizeGenreRecord, normalizeTracks, predeterminedGenreForArtist } from './corrections.js';
import {
  deleteDataset,
  getActiveDataset,
  getCachedArtistTags,
  getDataset,
  normalizeKey,
  saveArtistTags,
  saveDataset,
  setActiveDataset,
} from './storage.js';
import { createSignal, renderGenreStream } from './stream.js?v=20261229';
import { renderLegend, renderTreemap } from './treemap.js?v=20261229';

const ROUTE_META = {
  achievers: { description: 'Who reached the mark first.', title: 'Milestones' },
  cloud: { description: '', title: 'Artist map' },
  increment: { description: 'How many artists you have played that often.', title: 'Play counts' },
  input: { description: '', title: '' },
  rankings: { description: '', title: 'Rankings' },
  stats: { description: '', title: 'Listening log' },
  timeline: { description: '', title: 'Genres over time' },
  'top-time': { description: '', title: 'Chart race' },
  treemap: { description: '', title: 'Genre map' },
  uniqued: { description: 'Artists with the most entries in your top songs or albums.', title: 'Repeat share' },
};

const DAY_SECONDS = 24 * 60 * 60;
const COMPLETE_DATE_VALUE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;
const TOP_TIME_MAX_ITEMS = 50;

const state = {
  achieverThreshold: 100,
  dataset: null,
  datasetSource: 'none',
  finishDate: '',
  homeRange: '365',
  incrementIncludeZero: true,
  incrementSize: 100,
  isLoading: false,
  rankCompareDate: '',
  rankType: 'artist',
  route: 'input',
  savedLookupRequestId: 0,
  savedSnapshotAvailable: false,
  startDate: '',
  statsSelectedKeys: [],
  statsPeriod: 'week',
  tagRequestId: 0,
  topTimeFrameIndex: 0,
  topTimeMode: 'cumulative',
  topTimePeriod: 'month',
  topTimePlaying: false,
  topTimeSignature: '',
  topTimeSpeed: 1,
  topTimeTop: 5,
  topTimeType: 'artist',
  topTimeWindow: 'year',
  tableSorts: {
    achievers: { direction: 'asc', key: 'rank' },
    rankings: { direction: 'asc', key: 'finishRank' },
    uniqued: { direction: 'asc', key: 'rank' },
  },
  tagsByArtist: new Map(),
  timelineSelectedKeys: [],
  timelinePeriod: 'month',
  timelineTop: 10,
  treemapFocusGenre: '',
  treemapGrouping: 'genre',
  treemapLimit: 50,
  treemapMode: 'genre',
  uniquedEndDate: '',
  uniquedMode: 'songs',
  uniquedTop: 50,
};

const elements = {
  accountRefresh: document.querySelector('#account-refresh'),
  accountUser: document.querySelector('#account-user'),
  dialNeedle: document.querySelector('.dial-needle'),
  dialTrack: document.querySelector('.dial-track'),
  home: document.querySelector('#home'),
  homeAlbums: document.querySelector('#home-albums'),
  homeArtists: document.querySelector('#home-artists'),
  homePlays: document.querySelector('#home-plays'),
  homeRanges: [...document.querySelectorAll('[data-home-range]')],
  homeSince: document.querySelector('#home-since'),
  homeStream: document.querySelector('#home-stream'),
  homeTracks: document.querySelector('#home-tracks'),
  achieverBody: document.querySelector('#achiever-body'),
  achieverHead: document.querySelector('#achiever-head'),
  achieverMetrics: document.querySelector('#achiever-metrics'),
  achieverSummary: document.querySelector('#achiever-summary'),
  achieverThreshold: document.querySelector('#achiever-threshold'),
  achieversContent: document.querySelector('#achievers-content'),
  achieversEmpty: document.querySelector('#achievers-empty'),
  deleteCurrent: document.querySelector('#delete-current'),
  finishDate: document.querySelector('#finish-date'),
  incrementChart: document.querySelector('#increment-chart'),
  incrementContent: document.querySelector('#increment-content'),
  incrementEmpty: document.querySelector('#increment-empty'),
  incrementIncludeZero: document.querySelector('#increment-include-zero'),
  incrementMetrics: document.querySelector('#increment-metrics'),
  incrementSize: document.querySelector('#increment-size'),
  incrementSummary: document.querySelector('#increment-summary'),
  loadApi: document.querySelector('#load-api'),
  loadSaved: document.querySelector('#load-saved'),
  updateApi: document.querySelector('#update-api'),
  loaderForm: document.querySelector('#loader-form'),
  loaderStatus: document.querySelector('#loader-status'),
  pageDescription: document.querySelector('#page-description'),
  pageTitle: document.querySelector('#page-title'),
  progressFill: document.querySelector('#progress-fill'),
  progressLabel: document.querySelector('#progress-label'),
  progressPercent: document.querySelector('#progress-percent'),
  progressShell: document.querySelector('#progress-shell'),
  progressStage: document.querySelector('#progress-stage'),
  rankBody: document.querySelector('#rank-body'),
  rankCompareDate: document.querySelector('#rank-compare-date'),
  rankContent: document.querySelector('#rank-content'),
  rankEmpty: document.querySelector('#rank-empty'),
  rankHead: document.querySelector('#rank-head'),
  rankGrowthChart: document.querySelector('#rank-growth-chart'),
  rankGrowthSummary: document.querySelector('#rank-growth-summary'),
  rankMetrics: document.querySelector('#rank-metrics'),
  rankSummary: document.querySelector('#rank-summary'),
  rankType: document.querySelector('#rank-type'),
  rangePresets: [...document.querySelectorAll('.range-preset[data-range-days]')],
  routeButtons: [...document.querySelectorAll('.dial-stop[data-route]')],
  saveAfterLoad: document.querySelector('#save-after-load'),
  saveBrowser: document.querySelector('#save-browser'),
  startDate: document.querySelector('#start-date'),
  statsContent: document.querySelector('#stats-content'),
  statsCumulativeChart: document.querySelector('#stats-cumulative-chart'),
  statsEmpty: document.querySelector('#stats-empty'),
  statsLegend: document.querySelector('#stats-legend'),
  statsMetrics: document.querySelector('#stats-metrics'),
  statsPeriodicChart: document.querySelector('#stats-periodic-chart'),
  statsPeriod: document.querySelector('#stats-period'),
  topTimeChart: document.querySelector('#top-time-chart'),
  topTimeContent: document.querySelector('#top-time-content'),
  topTimeEmpty: document.querySelector('#top-time-empty'),
  topTimeFrameLabel: document.querySelector('#top-time-frame-label'),
  topTimeMetrics: document.querySelector('#top-time-metrics'),
  topTimeMode: document.querySelector('#top-time-mode'),
  topTimePeriod: document.querySelector('#top-time-period'),
  topTimePlay: document.querySelector('#top-time-play'),
  topTimeScrubber: document.querySelector('#top-time-scrubber'),
  topTimeSpeed: document.querySelector('#top-time-speed'),
  topTimeStepLabel: document.querySelector('#top-time-step-label'),
  topTimeSummary: document.querySelector('#top-time-summary'),
  topTimeTitle: document.querySelector('#top-time-title'),
  topTimeTop: document.querySelector('#top-time-top'),
  topTimeType: document.querySelector('#top-time-type'),
  topTimeWindow: document.querySelector('#top-time-window'),
  timelineContent: document.querySelector('#timeline-content'),
  timelineCumulativeCounts: document.querySelector('#timeline-cumulative-counts'),
  timelineCumulativePercentages: document.querySelector('#timeline-cumulative-percentages'),
  timelineEmpty: document.querySelector('#timeline-empty'),
  timelineLegend: document.querySelector('#timeline-legend'),
  timelinePeriod: document.querySelector('#timeline-period'),
  timelineRollingCounts: document.querySelector('#timeline-rolling-counts'),
  timelineRollingPercentages: document.querySelector('#timeline-rolling-percentages'),
  timelineSummary: document.querySelector('#timeline-summary'),
  timelineTop: document.querySelector('#timeline-top'),
  treemapBreadcrumb: document.querySelector('#treemap-breadcrumb'),
  treemapContent: document.querySelector('#treemap-content'),
  treemapEmpty: document.querySelector('#treemap-empty'),
  treemapGrouping: document.querySelector('#treemap-grouping'),
  treemapLegend: document.querySelector('#treemap-legend'),
  treemapLimit: document.querySelector('#treemap-limit'),
  treemapMode: document.querySelector('#treemap-mode'),
  treemapReset: document.querySelector('#treemap-reset'),
  treemapStatus: document.querySelector('#treemap-status'),
  treemapSummary: document.querySelector('#treemap-summary'),
  treemapSvg: document.querySelector('#treemap-svg'),
  uniquedBody: document.querySelector('#uniqued-body'),
  uniquedContent: document.querySelector('#uniqued-content'),
  uniquedEmpty: document.querySelector('#uniqued-empty'),
  uniquedEndDate: document.querySelector('#uniqued-end-date'),
  uniquedHead: document.querySelector('#uniqued-head'),
  uniquedMetrics: document.querySelector('#uniqued-metrics'),
  uniquedMode: document.querySelector('#uniqued-mode'),
  uniquedSummary: document.querySelector('#uniqued-summary'),
  uniquedTop: document.querySelector('#uniqued-top'),
  usernameInput: document.querySelector('#username-input'),
  views: [...document.querySelectorAll('.page-view')],
};

const VIEW_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const MONTH_VIEW_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
const YEAR_VIEW_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { year: 'numeric' });
const TOP_TIME_PLAYBACK_BASE_MS = 900;
const TOP_TIME_PLAYBACK_MIN_MS = 140;
const signal = createSignal(document.querySelector('#signal'));
let homeColors = {};
let topTimeTimer = null;
let topTimeAnimationCache = {
  dataset: null,
  key: '',
  value: null,
};

function escapeHtml(value) {
  return `${value || ''}`
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function setStatus(message, tone = 'info') {
  elements.loaderStatus.textContent = message;
  elements.loaderStatus.classList.remove('info', 'success', 'warning', 'error');
  elements.loaderStatus.classList.add(tone);
}

function setButtonText(button, label) {
  if (!button) {
    return;
  }

  const target = button.querySelector('.button-text') || button;
  target.textContent = label;
}

function fullscreenEnabled() {
  return Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

async function requestElementFullscreen(element) {
  if (!element) {
    return;
  }

  if (element.requestFullscreen) {
    await element.requestFullscreen();
    return;
  }

  if (element.webkitRequestFullscreen) {
    element.webkitRequestFullscreen();
  }
}

async function exitElementFullscreen() {
  if (document.exitFullscreen) {
    await document.exitFullscreen();
    return;
  }

  if (document.webkitExitFullscreen) {
    document.webkitExitFullscreen();
  }
}

function fullscreenButtons() {
  return [...document.querySelectorAll('.graph-fullscreen-button[data-fullscreen-target]')];
}

function syncFullscreenButtons() {
  const activeElement = fullscreenElement();
  const supported = fullscreenEnabled();

  for (const button of fullscreenButtons()) {
    const targetId = button.dataset.fullscreenTarget || '';
    const target = targetId ? document.getElementById(targetId) : null;
    const isActive = Boolean(target && activeElement === target);
    const label = isActive ? 'Exit full screen' : 'Full screen';
    const icon = isActive ? 'close_fullscreen' : 'open_in_full';
    const iconElement = button.querySelector('.graph-fullscreen-button__icon');
    const labelElement = button.querySelector('.graph-fullscreen-button__label');

    button.hidden = !supported || !target;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);

    if (iconElement) {
      iconElement.textContent = icon;
    }

    if (labelElement) {
      labelElement.textContent = label;
    }
  }
}

async function toggleGraphFullscreen(target) {
  if (!target || !fullscreenEnabled()) {
    return;
  }

  const activeElement = fullscreenElement();
  if (activeElement === target) {
    await exitElementFullscreen();
    return;
  }

  if (activeElement) {
    await exitElementFullscreen();
  }

  await requestElementFullscreen(target);
}

function setProgress(visible, ratio = 0, label = '', stage = 'Loading') {
  const safeRatio = Math.max(0, Math.min(ratio, 1));
  document.body.toggleAttribute('data-progress', visible);
  elements.progressShell.classList.toggle('hidden', !visible);
  elements.progressShell.setAttribute('aria-busy', visible ? 'true' : 'false');
  elements.progressFill.style.width = `${safeRatio * 100}%`;
  elements.progressPercent.textContent = `${Math.round(safeRatio * 100)}%`;
  elements.progressStage.textContent = stage;
  elements.progressLabel.textContent = label;
  signal.setProgress(visible ? safeRatio : 1);
}

function currentStartTimestamp() {
  return dateInputToEndTimestamp(state.startDate || dateControlValueToIso(elements.startDate));
}

function currentFinishTimestamp() {
  return dateInputToEndTimestamp(state.finishDate || dateControlValueToIso(elements.finishDate));
}

function latestDatasetTimestamp() {
  return state.dataset?.tracks?.[state.dataset.tracks.length - 1]?.timestamp || null;
}

function latestDatasetDateInput() {
  return timestampToDateInput(latestDatasetTimestamp());
}

function currentRankCompareTimestamp() {
  return dateInputToEndTimestamp(state.rankCompareDate || dateControlValueToIso(elements.rankCompareDate));
}

function windowStartTimestamp() {
  const dateInput = state.startDate || dateControlValueToIso(elements.startDate);
  if (!dateInput) {
    return null;
  }

  const date = new Date(`${dateInput}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return Math.floor(date.getTime() / 1000);
}

function artistScrobbleCountsToTimestamp(dataset, finishTimestamp) {
  const tracks = tracksInWindow(Array.isArray(dataset?.tracks) ? dataset.tracks : [], null, finishTimestamp);
  const counts = new Map();

  for (const track of tracks) {
    const key = normalizeKey(track.artist);
    const current = counts.get(key);
    if (current) {
      current.count += 1;
    } else {
      counts.set(key, { artist: track.artist, count: 1 });
    }
  }

  return [...counts.values()];
}

function normalizeIncrementSize(value) {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) ? Math.min(1_000_000, Math.max(1, parsed)) : 100;
}

function buildIncrementRows(dataset, incrementSize, includeZero, finishTimestamp) {
  const increment = normalizeIncrementSize(incrementSize);
  const artistCounts = artistScrobbleCountsToTimestamp(dataset, finishTimestamp);
  const maxCount = artistCounts.reduce((maximum, artist) => Math.max(maximum, artist.count), 0);
  const firstLower = includeZero ? 0 : increment;
  const countsByBand = new Map();

  for (const artist of artistCounts) {
    const lower = Math.floor(artist.count / increment) * increment;
    if (lower < firstLower) {
      continue;
    }

    countsByBand.set(lower, (countsByBand.get(lower) || 0) + 1);
  }

  const populatedBands = [...countsByBand.entries()].sort(([left], [right]) => left - right);
  const maximumVisibleBands = 300;
  const compressionFactor = Math.max(1, Math.ceil(populatedBands.length / maximumVisibleBands));
  const effectiveIncrement = increment * compressionFactor;
  const visibleCounts = new Map();

  for (const [lower, artistCount] of populatedBands) {
    const chartLower = firstLower + Math.floor((lower - firstLower) / effectiveIncrement) * effectiveIncrement;
    visibleCounts.set(chartLower, (visibleCounts.get(chartLower) || 0) + artistCount);
  }

  const rows = [...visibleCounts.entries()].map(([lower, artistCount]) => ({
    artistCount,
    label: `${formatNumber(lower)}-${formatNumber(lower + effectiveIncrement)}`,
    lower,
    upper: lower + effectiveIncrement,
  }));

  return {
    artistTotal: artistCounts.length,
    effectiveIncrement,
    maxCount,
    rows,
  };
}

function retainSelectedKeys(selectedKeys, allowedKeys) {
  const allowed = new Set((allowedKeys || []).map((key) => `${key}`));
  return (selectedKeys || []).map((key) => `${key}`).filter((key) => allowed.has(key));
}

function toggleSelectedKey(selectedKeys, key) {
  const normalizedKey = `${key || ''}`;
  if (!normalizedKey) {
    return [];
  }

  const currentKeys = (selectedKeys || []).map((item) => `${item}`);
  return currentKeys.includes(normalizedKey)
    ? currentKeys.filter((item) => item !== normalizedKey)
    : [...currentKeys, normalizedKey];
}

function startOfUtcDayTimestamp(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  const date = new Date(timestamp * 1000);
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 1000);
}

function syncActionAvailability() {
  const inputUsername = elements.usernameInput.value.trim();
  const normalizedInputUser = normalizeKey(inputUsername);
  const hasUsername = Boolean(inputUsername);
  const hasDataset = Boolean(state.dataset?.tracks?.length);
  const datasetMatchesInput = hasDataset && normalizeKey(state.dataset?.username) === normalizedInputUser;
  const canIncrementallyUpdate = hasUsername && (datasetMatchesInput || state.savedSnapshotAvailable);
  const analysisEnabled = hasDataset && !state.isLoading;

  elements.loadApi.disabled = state.isLoading || !hasUsername;
  elements.updateApi.disabled = state.isLoading;
  elements.loadSaved.disabled = state.isLoading;
  elements.saveBrowser.disabled = state.isLoading;
  elements.deleteCurrent.disabled = state.isLoading;
  elements.accountRefresh.disabled = state.isLoading;

  // Only offer what can be done right now.
  elements.updateApi.hidden = !canIncrementallyUpdate;
  elements.loadSaved.hidden = !state.savedSnapshotAvailable || datasetMatchesInput;
  elements.saveBrowser.hidden = !datasetMatchesInput || state.savedSnapshotAvailable;
  elements.deleteCurrent.hidden = !hasUsername || !state.savedSnapshotAvailable;

  for (const button of elements.routeButtons) {
    button.disabled = button.dataset.route !== 'input' && !analysisEnabled;
  }

  if (!hasDataset && state.route !== 'input') {
    setRoute('input');
  }
}

function disableLoading(disabled) {
  state.isLoading = disabled;

  for (const control of [
    elements.achieverThreshold,
    elements.finishDate,
    elements.rankCompareDate,
    elements.rankType,
    elements.saveAfterLoad,
    elements.saveBrowser,
    elements.startDate,
    elements.statsPeriod,
    elements.topTimeMode,
    elements.topTimePeriod,
    elements.topTimePlay,
    elements.topTimeScrubber,
    elements.topTimeSpeed,
    elements.topTimeTop,
    elements.topTimeType,
    elements.topTimeWindow,
    elements.timelinePeriod,
    elements.timelineTop,
    elements.treemapGrouping,
    elements.treemapLimit,
    elements.treemapMode,
    elements.uniquedEndDate,
    elements.uniquedMode,
    elements.uniquedTop,
    elements.usernameInput,
  ]) {
    control.disabled = disabled;
  }

  syncActionAvailability();
}

function mapGenresByArtist(recordsByArtist) {
  return new Map(
    Object.entries(recordsByArtist || {})
      .map(([key, record]) => {
        const normalized = normalizeGenreRecord(record, key);
        const artistKey = normalizeKey(normalized.artist || key);
        return artistKey ? [artistKey, normalized] : null;
      })
      .filter(Boolean),
  );
}

function syncDatasetGenresFromState() {
  if (!state.dataset) {
    return;
  }

  state.dataset.genresByArtist = Object.fromEntries(state.tagsByArtist.entries());
  resetTopTimeAnimationCache();
}

function renderMetricStrip(container, items) {
  container.innerHTML = items
    .map(
      (item) => `
        <article class="metric-card">
          <span>${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.value)}</strong>
        </article>
      `,
    )
    .join('');
}

function cloudTargetUsername() {
  return state.dataset?.username || elements.usernameInput.value.trim() || '';
}

function compareSortValues(left, right) {
  if (left === right) {
    return 0;
  }

  if (left === null || left === undefined || left === '') {
    return 1;
  }

  if (right === null || right === undefined || right === '') {
    return -1;
  }

  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }

  return `${left}`.localeCompare(`${right}`, undefined, { numeric: true, sensitivity: 'base' });
}

function defaultSortDirection(tableName, key) {
  const descendingKeys = new Set([
    'artistCount',
    'count',
    'currentTotal',
    'finishCount',
    'playDelta',
    'rankDelta',
    'scrobblePercentIncrease',
    'scrobbles',
    'startCount',
  ]);
  if (descendingKeys.has(key)) {
    return 'desc';
  }

  return 'asc';
}

function setTableSort(tableName, key) {
  const current = state.tableSorts[tableName];
  if (current?.key === key) {
    state.tableSorts[tableName] = {
      direction: current.direction === 'asc' ? 'desc' : 'asc',
      key,
    };
    return;
  }

  state.tableSorts[tableName] = {
    direction: defaultSortDirection(tableName, key),
    key,
  };
}

function sortedRows(rows, tableName) {
  const sortState = state.tableSorts[tableName];
  if (!sortState?.key) {
    return [...rows];
  }

  return rows
    .map((row, index) => ({ index, row }))
    .sort((left, right) => {
      const valueCompare = compareSortValues(left.row[sortState.key], right.row[sortState.key]);
      if (valueCompare !== 0) {
        return sortState.direction === 'asc' ? valueCompare : -valueCompare;
      }

      return left.index - right.index;
    })
    .map((entry) => entry.row);
}

function renderSortButton(tableName, key, label) {
  const sortState = state.tableSorts[tableName];
  const isActive = sortState?.key === key;
  const indicator = isActive ? (sortState.direction === 'asc' ? '▲' : '▼') : '↕';

  return `
    <button class="sort-button ${isActive ? 'is-active' : ''}" data-table-sort="${tableName}" data-sort-key="${key}" type="button">
      <span>${escapeHtml(label)}</span>
      <span class="sort-indicator" aria-hidden="true">${indicator}</span>
    </button>
  `;
}

function formatDaySpan(value) {
  if (!Number.isFinite(value)) {
    return '-';
  }

  return `${formatNumber(Math.round(value))} days`;
}

function formatPercentIncrease(value) {
  if (!Number.isFinite(value)) {
    return '-';
  }

  return `${formatNumber(Math.trunc(value))}%`;
}

function formatViewDate(value) {
  if (!value) {
    return '-';
  }

  return VIEW_DATE_FORMATTER.format(value);
}

function formatPeriodViewDate(value, period) {
  if (!value) {
    return '-';
  }

  if (period === 'year') {
    return YEAR_VIEW_DATE_FORMATTER.format(value);
  }

  if (period === 'month' || period === 'quarter') {
    return MONTH_VIEW_DATE_FORMATTER.format(value);
  }

  return formatViewDate(value);
}

function normalizeTopTimeSpeed(value) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 1;
  }

  return parsed;
}

function topTimeAnimationOptions() {
  return {
    finishTimestamp: currentFinishTimestamp(),
    mode: state.topTimeMode,
    period: state.topTimePeriod,
    rollingWindowPeriod: state.topTimeWindow,
    startTimestamp: windowStartTimestamp(),
    topCount: state.topTimeTop,
    type: state.topTimeType,
  };
}

function topTimeAnimationCacheKey(options) {
  return [
    options.type,
    options.topCount,
    options.period,
    options.mode,
    options.rollingWindowPeriod,
    options.startTimestamp,
    options.finishTimestamp,
  ].join('|');
}

function getTopTimeAnimation() {
  const options = topTimeAnimationOptions();
  const cacheKey = topTimeAnimationCacheKey(options);

  if (topTimeAnimationCache.dataset === state.dataset && topTimeAnimationCache.key === cacheKey) {
    return topTimeAnimationCache.value;
  }

  const animation = buildTopItemsAnimation(state.dataset, options);
  topTimeAnimationCache = {
    dataset: state.dataset,
    key: cacheKey,
    value: animation,
  };
  return animation;
}

function resetTopTimeAnimationCache() {
  topTimeAnimationCache = {
    dataset: null,
    key: '',
    value: null,
  };
}

function topTimePlaybackIntervalMs() {
  return Math.max(TOP_TIME_PLAYBACK_MIN_MS, Math.round(TOP_TIME_PLAYBACK_BASE_MS / normalizeTopTimeSpeed(state.topTimeSpeed)));
}

function topTimePlaybackDelayMs() {
  const interval = topTimePlaybackIntervalMs();
  return Math.max(60, interval - Math.min(32, Math.round(interval * 0.03)));
}

function topTimePlaybackTransitionMs() {
  const interval = topTimePlaybackIntervalMs();
  return Math.max(220, interval + Math.min(48, Math.round(interval * 0.04)));
}

function topTimeTypeLabel(type, plural = true) {
  const safeType = `${type || 'artist'}`.toLowerCase();
  if (safeType === 'album') {
    return plural ? 'albums' : 'album';
  }

  if (safeType === 'track') {
    return plural ? 'tracks' : 'track';
  }

  if (safeType === 'genre') {
    return plural ? 'genres' : 'genre';
  }

  if (safeType === 'parentgenre') {
    return plural ? 'parent genres' : 'parent genre';
  }

  return plural ? 'artists' : 'artist';
}

function stopTopTimePlayback() {
  if (topTimeTimer) {
    window.clearTimeout(topTimeTimer);
    topTimeTimer = null;
  }

  state.topTimePlaying = false;
}

function topTimeSignature(animation) {
  const frames = animation?.frames || [];
  const lastFrame = frames.length ? frames[frames.length - 1] : null;

  return [
    state.topTimeType,
    state.topTimeTop,
    state.topTimePeriod,
    state.topTimeMode,
    state.topTimeWindow,
    windowStartTimestamp(),
    currentFinishTimestamp(),
    frames.length,
    frames[0]?.date?.getTime?.() || 0,
    lastFrame?.date?.getTime?.() || 0,
  ].join('|');
}

function syncTopTimePlaybackButton(frameCount = 0) {
  if (!elements.topTimePlay) {
    return;
  }

  const atEnd = frameCount > 0 && state.topTimeFrameIndex >= frameCount - 1;
  const label = state.topTimePlaying ? 'Pause' : atEnd && frameCount > 1 ? 'Replay' : 'Play';
  elements.topTimePlay.textContent = label;
  elements.topTimePlay.disabled = frameCount <= 1;
}

function syncTopTimePlayback(animation) {
  if (topTimeTimer) {
    window.clearTimeout(topTimeTimer);
    topTimeTimer = null;
  }

  const frameCount = animation?.frames?.length || 0;
  if (!state.topTimePlaying || state.route !== 'top-time' || frameCount <= 1) {
    if (frameCount <= 1) {
      state.topTimePlaying = false;
    }
    syncTopTimePlaybackButton(frameCount);
    return;
  }

  if (state.topTimeFrameIndex >= frameCount - 1) {
    state.topTimePlaying = false;
    syncTopTimePlaybackButton(frameCount);
    return;
  }

  syncTopTimePlaybackButton(frameCount);
  topTimeTimer = window.setTimeout(() => {
    state.topTimeFrameIndex = Math.min(state.topTimeFrameIndex + 1, frameCount - 1);
    renderTopTime();
  }, topTimePlaybackDelayMs());
}

function topTimeWindowLabel(animation, frame) {
  const windowPeriod = animation.mode === 'rolling' ? animation.rollingWindowPeriod : animation.period;
  const start = formatPeriodViewDate(frame.windowStartDate, windowPeriod);
  const end = formatPeriodViewDate(frame.windowEndDate || frame.date, animation.period);
  return `${start} to ${end}`;
}

function syncCloudPageFromApp(options = {}) {
  const username = cloudTargetUsername();
  if (!window.GraphFmCloud?.syncFromApp) {
    return;
  }

  void window.GraphFmCloud.syncFromApp(username, {
    dataset: state.dataset,
    ...options,
  });
}

function viewMeta(route) {
  return ROUTE_META[route] || ROUTE_META.input;
}

function updateHero() {
  const meta = viewMeta(state.route);
  elements.pageTitle.textContent = meta.title;
  elements.pageDescription.textContent = meta.description;
}

function updateAccount() {
  const loaded = Boolean(state.dataset?.tracks?.length);
  if (document.body.toggleAttribute('data-loaded', loaded)) {
    moveNeedle();
  }
  elements.accountUser.textContent = state.dataset?.username || '';
  elements.home.classList.toggle('hidden', !loaded);
  signal.setRunning(!loaded);
}

function moveNeedle() {
  const active = elements.routeButtons.find((button) => button.dataset.route === state.route);
  if (!active?.offsetWidth) {
    return;
  }

  const center = active.offsetLeft + active.offsetWidth / 2;
  elements.dialNeedle.style.transform = `translateX(${center}px)`;
  const dial = elements.dialTrack.parentElement;
  dial.scrollTo({ behavior: 'smooth', left: center - dial.clientWidth / 2 });
}

function setRoute(route) {
  if (state.route === 'top-time' && route !== 'top-time') {
    stopTopTimePlayback();
  }

  state.route = route;
  document.body.dataset.route = route;
  window.location.hash = route;

  for (const view of elements.views) {
    view.classList.toggle('hidden', view.dataset.view !== route);
  }

  for (const button of elements.routeButtons) {
    const active = button.dataset.route === route;
    button.classList.toggle('active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  }

  moveNeedle();
  renderCurrentView();
}

function movementTone(row) {
  if (row.rankDelta > 0) {
    return 'up';
  }

  if (row.rankDelta < 0) {
    return 'down';
  }

  return 'flat';
}

function topEntries(tracks, labelOf, secondaryOf) {
  const counts = new Map();
  for (const track of tracks) {
    const label = labelOf(track);
    if (!label) {
      continue;
    }

    const secondary = secondaryOf(track);
    const key = `${normalizeKey(label)}::${normalizeKey(secondary)}`;
    const entry = counts.get(key) || { count: 0, label, secondary, track };
    entry.count += 1;
    counts.set(key, entry);
  }

  return [...counts.values()].sort((left, right) => right.count - left.count).slice(0, 10);
}

function renderTopList(container, entries, colors) {
  const max = entries[0]?.count || 1;
  container.innerHTML = entries
    .map((entry) => {
      const color = colors[genreForTrack(entry.track, state.dataset.genresByArtist)] || 'var(--other)';
      return `
        <li>
          <span class="top-list__name">${escapeHtml(entry.label)}${
            entry.secondary ? ` <small>${escapeHtml(entry.secondary)}</small>` : ''
          }</span>
          <span class="top-list__count">${escapeHtml(formatNumber(entry.count))}</span>
          <span class="top-list__bar" style="width:${(entry.count / max) * 100}%;background:${color}"></span>
        </li>
      `;
    })
    .join('');
}

function renderOverview() {
  const tracks = state.dataset?.tracks;
  if (!tracks?.length) {
    return;
  }

  const first = tracks[0].timestamp;
  const latest = latestDatasetTimestamp();
  const allTime = state.homeRange === 'all';
  const start = allTime ? first : Math.max(first, latest - 365 * DAY_SECONDS);
  const visibleTracks = tracksInWindow(tracks, start, latest);

  elements.homePlays.textContent = `${formatNumber(visibleTracks.length)} plays`;
  elements.homeSince.textContent = allTime ? `since ${MONTH_VIEW_DATE_FORMATTER.format(new Date(first * 1000))}` : 'in 12 months';
  for (const button of elements.homeRanges) {
    button.setAttribute('aria-pressed', `${button.dataset.homeRange === state.homeRange}`);
  }

  // Only draw full rolling windows, so the left edge isn't an artificial ramp from zero.
  const longView = latest - start > 500 * DAY_SECONDS;
  const timeline = buildGenreTimeline(
    state.dataset,
    longView ? 'quarter' : 'month',
    30,
    Math.max(first, start - 100 * DAY_SECONDS),
    latest,
  );
  if (timeline) {
    const from = longView ? Math.max(start, first + 90 * DAY_SECONDS) : start;
    timeline.rollingCounts = timeline.rollingCounts.filter((row) => row.date.getTime() >= from * 1000);
  }
  const colors = renderGenreStream(elements.homeStream, timeline, formatNumber, homeColors);
  homeColors = colors;

  renderTopList(elements.homeArtists, topEntries(visibleTracks, (track) => track.artist, () => ''), colors);
  renderTopList(elements.homeAlbums, topEntries(visibleTracks, (track) => track.album, (track) => track.artist), colors);
  renderTopList(elements.homeTracks, topEntries(visibleTracks, (track) => track.track, (track) => track.artist), colors);
}

function renderRankings() {
  const comparison = buildComparison(state.dataset, currentRankCompareTimestamp(), latestDatasetTimestamp(), state.rankType);
  if (!comparison || comparison.error || !comparison.rows.length) {
    elements.rankEmpty.classList.remove('hidden');
    elements.rankContent.classList.add('hidden');
    elements.rankEmpty.textContent = comparison?.error || 'Choose a comparison date that includes at least one scrobble.';
    return;
  }

  elements.rankEmpty.classList.add('hidden');
  elements.rankContent.classList.remove('hidden');

  const rows = sortedRows(comparison.rows, 'rankings');
  const movers = comparison.rows.filter((row) => row.rankDelta > 0).length;
  const decliners = comparison.rows.filter((row) => row.rankDelta < 0).length;
  const newcomers = comparison.rows.filter((row) => row.isNew).length;
  const columnLabel =
    state.rankType === 'album'
      ? 'Album'
      : state.rankType === 'track'
        ? 'Track'
        : state.rankType === 'genre'
          ? 'Genre'
          : state.rankType === 'parentGenre'
            ? 'Genre family'
            : 'Artist';
  const isGenreLike = state.rankType === 'genre' || state.rankType === 'parentGenre';
  const artistCountLabel = state.rankType === 'parentGenre' ? 'Artists' : 'Artists';

  renderMetricStrip(elements.rankMetrics, [
    { label: 'Climbed', value: formatNumber(movers) },
    { label: 'Slipped', value: formatNumber(decliners) },
    { label: 'New', value: formatNumber(newcomers) },
  ]);

  elements.rankSummary.textContent = `${formatDate(comparison.startSnapshot.timestamp)} against ${formatDate(comparison.finishSnapshot.timestamp)}.`;
  elements.rankGrowthSummary.textContent = 'How much the plays at each rank have grown. Top 500, at least 10 plays.';

  if (state.rankType === 'album' || state.rankType === 'track') {
    elements.rankHead.innerHTML = `
      <tr>
        <th>${renderSortButton('rankings', 'label', columnLabel)}</th>
        <th>${renderSortButton('rankings', 'secondary', 'Artist')}</th>
        <th>${renderSortButton('rankings', 'finishRank', 'Now')}</th>
        <th>${renderSortButton('rankings', 'startRank', 'Then')}</th>
        <th>${renderSortButton('rankings', 'finishCount', 'Plays now')}</th>
        <th>${renderSortButton('rankings', 'startCount', 'Plays then')}</th>
        <th>${renderSortButton('rankings', 'rankDelta', 'Move')}</th>
        <th>${renderSortButton('rankings', 'playDelta', 'New plays')}</th>
        <th>${renderSortButton('rankings', 'scrobblePercentIncrease', 'Growth')}</th>
      </tr>
    `;
  } else if (isGenreLike) {
    elements.rankHead.innerHTML = `
      <tr>
        <th>${renderSortButton('rankings', 'label', columnLabel)}</th>
        <th>${renderSortButton('rankings', 'finishRank', 'Now')}</th>
        <th>${renderSortButton('rankings', 'startRank', 'Then')}</th>
        <th>${renderSortButton('rankings', 'finishCount', 'Plays now')}</th>
        <th>${renderSortButton('rankings', 'startCount', 'Plays then')}</th>
        <th>${renderSortButton('rankings', 'rankDelta', 'Move')}</th>
        <th>${renderSortButton('rankings', 'playDelta', 'New plays')}</th>
        <th>${renderSortButton('rankings', 'scrobblePercentIncrease', 'Growth')}</th>
        <th>${renderSortButton('rankings', 'artistCount', artistCountLabel)}</th>
      </tr>
    `;
  } else {
    elements.rankHead.innerHTML = `
      <tr>
        <th>${renderSortButton('rankings', 'label', 'Artist')}</th>
        <th>${renderSortButton('rankings', 'finishRank', 'Now')}</th>
        <th>${renderSortButton('rankings', 'startRank', 'Then')}</th>
        <th>${renderSortButton('rankings', 'finishCount', 'Plays now')}</th>
        <th>${renderSortButton('rankings', 'startCount', 'Plays then')}</th>
        <th>${renderSortButton('rankings', 'rankDelta', 'Move')}</th>
        <th>${renderSortButton('rankings', 'playDelta', 'New plays')}</th>
        <th>${renderSortButton('rankings', 'scrobblePercentIncrease', 'Growth')}</th>
      </tr>
    `;
  }

  elements.rankBody.innerHTML = rows
    .map((row) => {
      const movement = `<span class="movement movement--${movementTone(row)}">${escapeHtml(formatRankMovement(row.rankDelta))}</span>`;
      const scrobbleChange = `${row.playDelta > 0 ? '+' : ''}${formatNumber(row.playDelta)}`;
      const scrobblePercentIncrease = formatPercentIncrease(row.scrobblePercentIncrease);

      if (state.rankType === 'album' || state.rankType === 'track') {
        return `
          <tr>
            <td>${escapeHtml(row.label)}</td>
            <td>${escapeHtml(row.secondary)}</td>
            <td class="rank-cell">${row.finishRank}</td>
            <td class="rank-cell">${row.startRank || formatNumber(comparison.rows.length)}</td>
            <td class="rank-cell">${escapeHtml(formatNumber(row.finishCount))}</td>
            <td class="rank-cell">${escapeHtml(formatNumber(row.startCount))}</td>
            <td>${movement}</td>
            <td class="rank-cell">${escapeHtml(scrobbleChange)}</td>
            <td class="rank-cell">${escapeHtml(scrobblePercentIncrease)}</td>
          </tr>
        `;
      }

      if (isGenreLike) {
        return `
          <tr>
            <td>${escapeHtml(row.label)}</td>
            <td class="rank-cell">${row.finishRank}</td>
            <td class="rank-cell">${row.startRank || formatNumber(comparison.rows.length)}</td>
            <td class="rank-cell">${escapeHtml(formatNumber(row.finishCount))}</td>
            <td class="rank-cell">${escapeHtml(formatNumber(row.startCount))}</td>
            <td>${movement}</td>
            <td class="rank-cell">${escapeHtml(scrobbleChange)}</td>
            <td class="rank-cell">${escapeHtml(scrobblePercentIncrease)}</td>
            <td class="rank-cell">${escapeHtml(formatNumber(row.artistCount))}</td>
          </tr>
        `;
      }

      return `
        <tr>
          <td>${escapeHtml(row.label)}</td>
          <td class="rank-cell">${row.finishRank}</td>
          <td class="rank-cell">${row.startRank || formatNumber(comparison.rows.length)}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.finishCount))}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.startCount))}</td>
          <td>${movement}</td>
          <td class="rank-cell">${escapeHtml(scrobbleChange)}</td>
          <td class="rank-cell">${escapeHtml(scrobblePercentIncrease)}</td>
        </tr>
      `;
    })
    .join('');

  renderRankGrowthChart(elements.rankGrowthChart, {
    emptyMessage: 'No rank positions have at least 10 earlier plays to compare.',
    formatter: formatNumber,
    rows: comparison.rankGrowthRows,
  });
}

function activeTreemapTree() {
  const comparison = buildComparison(state.dataset, currentStartTimestamp(), currentFinishTimestamp(), 'artist', {
    windowStartTimestamp: windowStartTimestamp(),
  });
  if (!comparison || comparison.error) {
    return { comparison: null, tree: null };
  }

  return {
    comparison,
    tree: buildTreemapTree(comparison, state.tagsByArtist, {
      groupBy: state.treemapGrouping,
      limit: state.treemapLimit,
    }),
  };
}

function syncTreemapToolbar(tree) {
  const focused =
    tree?.children?.find((group) => normalizeKey(group.name) === normalizeKey(state.treemapFocusGenre)) || null;

  if (!focused) {
    state.treemapFocusGenre = '';
  }

  elements.treemapReset.classList.toggle('hidden', !focused);
  elements.treemapBreadcrumb.textContent = focused
    ? focused.name
    : 'Select a genre to zoom in.';
}

function paintTreemap(tree) {
  if (!tree?.children?.length) {
    elements.treemapEmpty.classList.remove('hidden');
    elements.treemapContent.classList.add('hidden');
    elements.treemapSvg.innerHTML = '';
    return;
  }

  elements.treemapEmpty.classList.add('hidden');
  elements.treemapContent.classList.remove('hidden');

  renderTreemap(elements.treemapSvg, tree, state.treemapMode, {
    focusGenre: state.treemapFocusGenre,
    onGenreSelect: (genreName) => {
      state.treemapFocusGenre = genreName;
      renderTreemapView();
    },
    onResetZoom: () => {
      state.treemapFocusGenre = '';
      renderTreemapView();
    },
  });
}

async function syncTreemapGenres(comparison) {
  if (!comparison) {
    return;
  }

  const artists = comparison.rows
    .filter((row) => row.finishRank <= state.treemapLimit && row.periodCount > 0)
    .map((row) => row.label);
  if (!artists.length) {
    return;
  }

  const requestId = ++state.tagRequestId;
  const cached = await getCachedArtistTags(artists);
  if (requestId !== state.tagRequestId) {
    return;
  }

  for (const [key, record] of Object.entries(cached)) {
    state.tagsByArtist.set(key, normalizeGenreRecord(record));
  }
  syncDatasetGenresFromState();

  const missing = artists.filter((artist) => !state.tagsByArtist.has(normalizeKey(artist)));
  if (!missing.length) {
    elements.treemapStatus.textContent = '';
    paintTreemap(activeTreemapTree().tree);
    return;
  }

  const chunkSize = 24;
  for (let index = 0; index < missing.length; index += chunkSize) {
    const batch = missing.slice(index, index + chunkSize);
    const response = await fetchArtistTags(batch);
    if (requestId !== state.tagRequestId) {
      return;
    }

    await saveArtistTags(response.artists);
    for (const [key, record] of Object.entries(response.artists || {})) {
      state.tagsByArtist.set(key, normalizeGenreRecord(record));
    }
    syncDatasetGenresFromState();
    elements.treemapStatus.textContent = `Fetched genres for ${formatNumber(
      Math.min(index + batch.length, missing.length),
    )} of ${formatNumber(missing.length)} missing artists.`;
    paintTreemap(activeTreemapTree().tree);
  }

  elements.treemapStatus.textContent = '';
}

function renderTreemapView() {
  const { comparison, tree } = activeTreemapTree();
  renderLegend(elements.treemapLegend, state.treemapMode);
  syncTreemapToolbar(tree);

  if (!comparison || !tree?.children?.length) {
    elements.treemapEmpty.classList.remove('hidden');
    elements.treemapContent.classList.add('hidden');
    elements.treemapEmpty.textContent =
      comparison?.error || 'Choose a period that contains artists with plays in the selected window.';
    elements.treemapSummary.textContent = '';
    elements.treemapStatus.textContent = '';
    elements.treemapSvg.innerHTML = '';
    return;
  }

  const visibleArtists = comparison.rows.filter((row) => row.finishRank <= state.treemapLimit && row.periodCount > 0);
  const taggedArtists = visibleArtists.filter((row) => state.tagsByArtist.has(normalizeKey(row.label))).length;
  elements.treemapSummary.textContent = '';
  elements.treemapStatus.textContent =
    taggedArtists < visibleArtists.length
      ? `Finding genres: ${formatNumber(taggedArtists)} of ${formatNumber(visibleArtists.length)} artists.`
      : '';

  paintTreemap(tree);
  if (state.route === 'treemap') {
    void syncTreemapGenres(comparison);
  }
}

function renderTimeline() {
  const timeline = buildGenreTimeline(
    state.dataset,
    state.timelinePeriod,
    state.timelineTop,
    windowStartTimestamp(),
    currentFinishTimestamp(),
  );

  if (!timeline) {
    elements.timelineEmpty.classList.remove('hidden');
    elements.timelineContent.classList.add('hidden');
    return;
  }

  elements.timelineEmpty.classList.add('hidden');
  elements.timelineContent.classList.remove('hidden');

  state.timelineSelectedKeys = retainSelectedKeys(state.timelineSelectedKeys, timeline.keys);

  elements.timelineSummary.textContent = `${timeline.windowDays}-day rolling window. Select genres to isolate them.`;

  renderLegendChips(
    elements.timelineLegend,
    timeline.keys.map((key) => ({
      color: timeline.colors[key],
      key,
      label: key,
    })),
    {
      maxItems: timeline.keys.length,
      onSelect: (key) => {
        state.timelineSelectedKeys = toggleSelectedKey(state.timelineSelectedKeys, key);
        renderTimeline();
      },
      selectedKeys: state.timelineSelectedKeys,
    },
  );

  renderStackedAreaChart(elements.timelineCumulativeCounts, {
    colors: timeline.colors,
    keys: timeline.keys,
    rows: timeline.cumulativeCounts,
    selectedKeys: state.timelineSelectedKeys,
  });
  renderStackedAreaChart(elements.timelineCumulativePercentages, {
    colors: timeline.colors,
    keys: timeline.keys,
    percent: true,
    rows: timeline.cumulativePercentages,
    selectedKeys: state.timelineSelectedKeys,
  });
  renderStackedAreaChart(elements.timelineRollingCounts, {
    colors: timeline.colors,
    keys: timeline.keys,
    rows: timeline.rollingCounts,
    selectedKeys: state.timelineSelectedKeys,
  });
  renderStackedAreaChart(elements.timelineRollingPercentages, {
    colors: timeline.colors,
    keys: timeline.keys,
    percent: true,
    rows: timeline.rollingPercentages,
    selectedKeys: state.timelineSelectedKeys,
  });
}

function renderStats() {
  const stats = buildListeningStats(state.dataset, state.statsPeriod, windowStartTimestamp(), currentFinishTimestamp());
  if (!stats) {
    elements.statsEmpty.classList.remove('hidden');
    elements.statsContent.classList.add('hidden');
    return;
  }

  elements.statsEmpty.classList.add('hidden');
  elements.statsContent.classList.remove('hidden');

  const series = metricSeries(stats.periodic);
  const seriesKeys = series.map((item) => item.key);
  state.statsSelectedKeys = retainSelectedKeys(state.statsSelectedKeys, seriesKeys);
  renderMetricStrip(elements.statsMetrics, [
    { label: 'Plays', value: formatNumber(stats.summary.scrobbles) },
    { label: 'Artists', value: formatNumber(stats.summary.uniqueArtists) },
    { label: 'Tracks', value: formatNumber(stats.summary.uniqueTracks) },
    { label: 'Genres', value: formatNumber(stats.summary.uniqueGenres) },
  ]);
  renderLegendChips(
    elements.statsLegend,
    series.map((item) => ({ color: item.color, key: item.key, label: item.label })),
    {
      onSelect: (key) => {
        state.statsSelectedKeys = toggleSelectedKey(state.statsSelectedKeys, key);
        renderStats();
      },
      selectedKeys: state.statsSelectedKeys,
    },
  );
  renderLineChart(elements.statsPeriodicChart, {
    formatter: (value) => formatNumber(Math.round(value)),
    selectedKeys: state.statsSelectedKeys,
    series,
    yLabel: 'Count',
  });
  renderLineChart(elements.statsCumulativeChart, {
    formatter: (value) => formatNumber(Math.round(value)),
    selectedKeys: state.statsSelectedKeys,
    series: metricSeries(stats.cumulative),
    yLabel: 'Cumulative count',
  });
}

function renderTopTime() {
  const animation = getTopTimeAnimation();

  if (elements.topTimeWindow) {
    elements.topTimeWindow.disabled = state.topTimeMode !== 'rolling';
  }

  if (elements.topTimeSpeed) {
    elements.topTimeSpeed.value = `${normalizeTopTimeSpeed(state.topTimeSpeed)}`;
  }

  if (!animation || animation.error || !animation.frames?.length) {
    stopTopTimePlayback();
    elements.topTimeEmpty.classList.remove('hidden');
    elements.topTimeContent.classList.add('hidden');
    elements.topTimeEmpty.textContent = animation?.error || 'Load a user to animate the top items over time.';
    elements.topTimeSummary.textContent = '';
    elements.topTimeFrameLabel.textContent = '';
    if (elements.topTimeChart) {
      elements.topTimeChart.innerHTML = '';
    }
    syncTopTimePlaybackButton(0);
    return;
  }

  const nextSignature = topTimeSignature(animation);
  if (nextSignature !== state.topTimeSignature) {
    state.topTimeSignature = nextSignature;
    state.topTimeFrameIndex = 0;
    state.topTimePlaying = false;
  }

  state.topTimeFrameIndex = Math.max(0, Math.min(state.topTimeFrameIndex, animation.frames.length - 1));

  const currentFrame = animation.frames[state.topTimeFrameIndex];
  const leader = currentFrame.entries[0] || null;
  const leaderLabel = leader?.secondary ? `${leader.label} — ${leader.secondary}` : leader?.label || '-';
  elements.topTimeEmpty.classList.add('hidden');
  elements.topTimeContent.classList.remove('hidden');
  elements.topTimeSummary.textContent = '';
  elements.topTimeTitle.textContent = `Top ${formatNumber(animation.topCount)} ${topTimeTypeLabel(animation.type)}`;
  elements.topTimeFrameLabel.textContent = topTimeWindowLabel(animation, currentFrame);

  renderMetricStrip(elements.topTimeMetrics, [
    { label: 'Leader', value: leaderLabel },
    { label: 'Their plays', value: formatNumber(leader?.count || 0) },
    { label: 'All plays', value: formatNumber(currentFrame.totalCount || 0) },
  ]);

  if (elements.topTimeScrubber) {
    elements.topTimeScrubber.min = '0';
    elements.topTimeScrubber.max = `${Math.max(animation.frames.length - 1, 0)}`;
    elements.topTimeScrubber.value = `${state.topTimeFrameIndex}`;
    elements.topTimeScrubber.disabled = animation.frames.length <= 1;
  }

  if (elements.topTimeStepLabel) {
    elements.topTimeStepLabel.textContent = `Frame ${formatNumber(state.topTimeFrameIndex + 1)} of ${formatNumber(animation.frames.length)}`;
  }

  renderBarRaceChart(elements.topTimeChart, {
    animate: true,
    colors: animation.colors,
    currentFrame,
    durationMs: state.topTimePlaying ? topTimePlaybackTransitionMs() : 120,
    frameLabel: formatPeriodViewDate(currentFrame.date, animation.period),
    topCount: animation.topCount,
  });

  syncTopTimePlayback(animation);
}

function renderAchievers() {
  const sourceRows = buildFirstAchievers(state.dataset, state.achieverThreshold, currentFinishTimestamp());
  if (!sourceRows.length) {
    elements.achieversEmpty.classList.remove('hidden');
    elements.achieversContent.classList.add('hidden');
    elements.achieversEmpty.textContent = 'No artists have reached that threshold inside the current finish-date snapshot.';
    return;
  }

  const rows = sortedRows(sourceRows, 'achievers');
  const rowsWithDaySpan = sourceRows.filter((row) => Number.isFinite(row.daysToThreshold));
  const averageDaysToThreshold = rowsWithDaySpan.length
    ? rowsWithDaySpan.reduce((total, row) => total + row.daysToThreshold, 0) / rowsWithDaySpan.length
    : null;
  elements.achieversEmpty.classList.add('hidden');
  elements.achieversContent.classList.remove('hidden');

  elements.achieverHead.innerHTML = `
    <tr>
      <th>${renderSortButton('achievers', 'rank', 'Rank')}</th>
      <th>${renderSortButton('achievers', 'artist', 'Artist')}</th>
      <th>${renderSortButton('achievers', 'firstTimestamp', 'First play')}</th>
      <th>${renderSortButton('achievers', 'achievedTimestamp', 'Got there')}</th>
      <th>${renderSortButton('achievers', 'daysToThreshold', 'Time taken')}</th>
      <th>${renderSortButton('achievers', 'currentTotal', 'Plays now')}</th>
    </tr>
  `;

  renderMetricStrip(elements.achieverMetrics, [
    { label: 'Artists got there', value: formatNumber(sourceRows.length) },
    { label: 'Average time', value: formatDaySpan(averageDaysToThreshold) },
    { label: 'First', value: formatDate(sourceRows[0].achievedTimestamp) },
    { label: 'Most recent', value: formatDate(sourceRows[sourceRows.length - 1].achievedTimestamp) },
  ]);

  elements.achieverSummary.textContent = '';

  elements.achieverBody.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <td class="rank-cell">${row.rank}</td>
          <td>${escapeHtml(row.artist)}</td>
          <td>${escapeHtml(formatDate(row.firstTimestamp))}</td>
          <td>${escapeHtml(formatDate(row.achievedTimestamp))}</td>
          <td class="rank-cell">${escapeHtml(formatDaySpan(row.daysToThreshold))}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.currentTotal))}</td>
        </tr>
      `,
    )
    .join('');
}

function renderIncrementAnalysis() {
  const increment = normalizeIncrementSize(state.incrementSize);
  const analysis = buildIncrementRows(state.dataset, increment, state.incrementIncludeZero, currentFinishTimestamp());
  const rows = analysis.rows.filter((row) => state.incrementIncludeZero || row.upper > increment);

  if (!state.dataset?.tracks?.length || !analysis.artistTotal) {
    elements.incrementEmpty.classList.remove('hidden');
    elements.incrementContent.classList.add('hidden');
    elements.incrementEmpty.textContent = 'Load a user to see increment analysis.';
    return;
  }

  elements.incrementEmpty.classList.add('hidden');
  elements.incrementContent.classList.remove('hidden');

  const visibleArtistTotal = rows.reduce((total, row) => total + row.artistCount, 0);
  renderMetricStrip(elements.incrementMetrics, [
    { label: 'Artists shown', value: formatNumber(visibleArtistTotal) },
    { label: 'Total artists', value: formatNumber(analysis.artistTotal) },
    { label: 'Most played', value: formatNumber(analysis.maxCount) },
  ]);

  elements.incrementSummary.textContent =
    analysis.effectiveIncrement > increment
      ? `Bands widened to ${formatNumber(analysis.effectiveIncrement)} plays so they fit.`
      : '';

  renderBarChart(elements.incrementChart, {
    bars: rows.map((row) => ({
      label: row.label,
      value: row.artistCount,
    })),
    emptyMessage: 'No artists fall inside the selected increment range.',
    formatter: formatNumber,
    valueLabel: 'Artists',
  });
}

function renderUniqued() {
  const finishTimestamp = dateInputToEndTimestamp(state.uniquedEndDate || state.finishDate);
  const sourceRows = buildUniqued(state.dataset, state.uniquedMode, state.uniquedTop, finishTimestamp);
  if (!sourceRows.length) {
    elements.uniquedEmpty.classList.remove('hidden');
    elements.uniquedContent.classList.add('hidden');
    return;
  }

  const rows = sortedRows(sourceRows, 'uniqued');
  elements.uniquedEmpty.classList.add('hidden');
  elements.uniquedContent.classList.remove('hidden');
  elements.uniquedHead.innerHTML = `
    <tr>
      <th>${renderSortButton('uniqued', 'artist', 'Artist')}</th>
      <th>${renderSortButton('uniqued', 'topItem', state.uniquedMode === 'albums' ? 'Top album' : 'Top song')}</th>
      <th>${renderSortButton('uniqued', 'rank', 'Rank')}</th>
      <th>${renderSortButton('uniqued', 'scrobbles', 'Plays')}</th>
      <th>${renderSortButton('uniqued', 'count', 'Entries')}</th>
    </tr>
  `;

  renderMetricStrip(elements.uniquedMetrics, [
    { label: 'Artists', value: formatNumber(sourceRows.length) },
  ]);

  elements.uniquedSummary.textContent = '';

  elements.uniquedBody.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <td>${escapeHtml(row.artist)}</td>
          <td>${escapeHtml(row.topItem)}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.rank))}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.scrobbles))}</td>
          <td class="rank-cell">${escapeHtml(formatNumber(row.count))}</td>
        </tr>
      `,
    )
    .join('');
}

function renderCloudView() {
  syncCloudPageFromApp();
}

function renderCurrentView() {
  updateHero();
  updateAccount();

  if (state.route === 'cloud') {
    renderCloudView();
    return;
  }

  if (state.route === 'rankings') {
    renderRankings();
    return;
  }

  if (state.route === 'treemap') {
    renderTreemapView();
    return;
  }

  if (state.route === 'timeline') {
    renderTimeline();
    return;
  }

  if (state.route === 'top-time') {
    renderTopTime();
    return;
  }

  if (state.route === 'stats') {
    renderStats();
    return;
  }

  if (state.route === 'increment') {
    renderIncrementAnalysis();
    return;
  }

  if (state.route === 'achievers') {
    renderAchievers();
    return;
  }

  if (state.route === 'uniqued') {
    renderUniqued();
    return;
  }

  renderOverview();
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

function isCompleteDateInputValue(control) {
  return Boolean(dateControlValueToIso(control));
}

function restoreDateInputValue(control, fallbackValue) {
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

function offsetDateInput(dateInput, days) {
  const endTimestamp = dateInputToEndTimestamp(dateInput);
  if (!Number.isFinite(endTimestamp)) {
    return '';
  }

  return timestampToDateInput(endTimestamp - days * 24 * 60 * 60);
}

function syncComparisonControls(dataset) {
  if (!dataset?.tracks?.length) {
    return;
  }

  const earliest = timestampToDateInput(dataset.tracks[0].timestamp);
  const latest = timestampToDateInput(dataset.tracks[dataset.tracks.length - 1].timestamp);
  const defaultFinish = latest;
  const defaultStart = clampDateString(offsetDateInput(defaultFinish, 365) || earliest, earliest, latest);

  state.startDate = defaultStart;
  state.finishDate = defaultFinish;
  state.rankCompareDate = defaultStart;
  state.uniquedEndDate = defaultFinish;

  elements.startDate.min = earliest;
  elements.startDate.max = latest;
  elements.finishDate.min = earliest;
  elements.finishDate.max = latest;
  elements.rankCompareDate.min = earliest;
  elements.rankCompareDate.max = latest;
  elements.uniquedEndDate.min = earliest;
  elements.uniquedEndDate.max = latest;
  setDateControlDisplayValue(elements.startDate, defaultStart);
  setDateControlDisplayValue(elements.finishDate, defaultFinish);
  setDateControlDisplayValue(elements.rankCompareDate, defaultStart);
  setDateControlDisplayValue(elements.uniquedEndDate, defaultFinish);
}

function applyDataset(dataset, source) {
  state.dataset = normalizeDataset(dataset);
  state.datasetSource = source;
  homeColors = {};
  state.tagsByArtist = mapGenresByArtist(state.dataset?.genresByArtist);
  state.treemapFocusGenre = '';
  resetTopTimeAnimationCache();

  if (!state.dataset) {
    state.startDate = '';
    state.finishDate = '';
    state.rankCompareDate = '';
    state.uniquedEndDate = '';
    setDateControlDisplayValue(elements.startDate, '');
    setDateControlDisplayValue(elements.finishDate, '');
    setDateControlDisplayValue(elements.rankCompareDate, '');
    setDateControlDisplayValue(elements.uniquedEndDate, '');
    updateAccount();
    updateHero();
    syncActionAvailability();
    renderCurrentView();
    void refreshSavedLookup();
    return;
  }

  syncComparisonControls(state.dataset);
  elements.usernameInput.value = state.dataset.username;
  window.GraphFmCloud?.setUsername?.(state.dataset.username);
  updateAccount();
  updateHero();
  syncActionAvailability();
  renderCurrentView();
  syncCloudPageFromApp({ force: true, quiet: true });
  void refreshSavedLookup();
}

function sortDataset(dataset) {
  const normalized = normalizeDataset(dataset);
  return {
    ...normalized,
    tracks: sortTracksAscending(normalized.tracks || []),
  };
}

async function refreshSavedLookup() {
  const username = elements.usernameInput.value.trim();
  const requestId = ++state.savedLookupRequestId;

  if (!username) {
    state.savedSnapshotAvailable = false;
    syncActionAvailability();
    return;
  }

  try {
    const dataset = await getDataset(username);
    if (requestId !== state.savedLookupRequestId) {
      return;
    }

    if (dataset) {
      state.savedSnapshotAvailable = true;
      syncActionAvailability();
      return;
    }

    state.savedSnapshotAvailable = false;
    syncActionAvailability();
  } catch (error) {
    if (requestId !== state.savedLookupRequestId) {
      return;
    }

    state.savedSnapshotAvailable = false;
    syncActionAvailability();
  }
}

async function handleSavedRestore(username) {
  if (state.isLoading) {
    return;
  }

  if (!username) {
    setStatus('Enter a username first.', 'warning');
    return;
  }

  setProgress(true, 1, '', 'Opening saved copy');
  setStatus('');

  try {
    const dataset = await getDataset(username);
    if (!dataset) {
      setStatus(`No saved copy of ${username} on this device.`, 'warning');
      return;
    }

    setRoute('input');
    setActiveDataset(dataset.username);
    applyDataset(sortDataset(dataset), 'browser');
    setStatus('');
  } catch (error) {
    setStatus(error.message || `Unable to restore the saved snapshot for ${username}.`, 'error');
  } finally {
    setProgress(false);
  }
}

function uniqueArtistsFromTracks(tracks) {
  const byKey = new Map();

  for (const track of tracks) {
    const artistKey = normalizeKey(track.artist);
    if (artistKey && !byKey.has(artistKey)) {
      byKey.set(artistKey, track.artist);
    }
  }

  return [...byKey.values()].sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
}

async function loadGenresForArtists(artists) {
  if (!artists.length) {
    return {};
  }

  const totalArtists = artists.length;
  const cached = await getCachedArtistTags(artists);
  const genresByArtist = Object.fromEntries(Object.entries(cached).map(([key, record]) => [key, normalizeGenreRecord(record)]));
  const missing = artists.filter((artist) => {
    const artistKey = normalizeKey(artist);
    const record = genresByArtist[artistKey];
    if (!record) {
      return true;
    }

    const predeterminedGenre = predeterminedGenreForArtist(artist);
    if (!predeterminedGenre) {
      return false;
    }

    const tags = Array.isArray(record.tags) ? record.tags : [];
    return tags.length <= 1;
  });
  let completed = Math.max(0, totalArtists - missing.length);

  setProgress(true, 0.82 + (completed / totalArtists) * 0.17, `${formatNumber(completed)} of ${formatNumber(totalArtists)} artists`, 'Finding genres');

  const chunkSize = 24;
  for (let index = 0; index < missing.length; index += chunkSize) {
    const batch = missing.slice(index, index + chunkSize);
    const response = await fetchArtistTags(batch);
    await saveArtistTags(response.artists);

    for (const [key, record] of Object.entries(response.artists || {})) {
      genresByArtist[key] = normalizeGenreRecord(record);
    }

    completed = Math.min(totalArtists, completed + batch.length);
    setProgress(true, 0.82 + (completed / totalArtists) * 0.17, `${formatNumber(completed)} of ${formatNumber(totalArtists)} artists`, 'Finding genres');
  }

  return genresByArtist;
}

async function loadAllScrobbles(username) {
  const dedupedTracks = await downloadScrobbles(username);

  const artists = uniqueArtistsFromTracks(dedupedTracks);
  setStatus('');
  const genresByArtist = await loadGenresForArtists(artists);

  return {
    genresByArtist,
    tracks: dedupedTracks,
    username,
  };
}

async function downloadScrobbles(username, options = {}) {
  const progressBase = 0.08;
  const progressSpan = 0.64;
  const requestOptions = {};
  const fromTimestamp = Number(options.fromTimestamp);

  if (Number.isFinite(fromTimestamp) && fromTimestamp > 0) {
    requestOptions.from = Math.floor(fromTimestamp);
  }

  setProgress(true, 0.04, options.connectLabel || '', options.connectStage || 'Connecting');
  const meta = await fetchScrobbleMeta(username, requestOptions);
  let tracks = [...meta.tracks];
  let loadedPages = 1;
  let loadedTracks = tracks.length;

  setProgress(true, progressBase + (meta.totalPages ? (loadedPages / meta.totalPages) * progressSpan : progressSpan), `${formatNumber(loadedTracks)} of ${formatNumber(meta.totalTracks || loadedTracks)} plays`, options.downloadStage || 'Fetching plays');

  const remainingPages = Array.from({ length: Math.max((meta.totalPages || 1) - 1, 0) }, (_, index) => index + 2);
  let cursor = 0;

  async function worker() {
    while (cursor < remainingPages.length) {
      const page = remainingPages[cursor];
      cursor += 1;
      const payload = await fetchScrobblePage(username, page, requestOptions);
      tracks = tracks.concat(payload.tracks);
      loadedPages += 1;
      loadedTracks += payload.tracks.length;
      const ratio = meta.totalPages ? loadedPages / meta.totalPages : 1;
      setProgress(true, progressBase + ratio * progressSpan, `${formatNumber(loadedTracks)} of ${formatNumber(meta.totalTracks || loadedTracks)} plays`, options.downloadStage || 'Fetching plays');
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, remainingPages.length || 1) }, () => worker()));

  const dedupedTracks = dedupeTracks(normalizeTracks(tracks));
  setProgress(true, 0.78, options.processingLabel || '', options.processingStage || 'Sorting');

  return dedupedTracks;
}

async function resolveUpdateBaseDataset(username) {
  if (normalizeKey(state.dataset?.username) === normalizeKey(username) && state.dataset?.tracks?.length) {
    return sortDataset(state.dataset);
  }

  const savedDataset = await getDataset(username);
  return savedDataset ? sortDataset(savedDataset) : null;
}

async function beginApiUpdate() {
  if (state.isLoading) {
    return;
  }

  const username = elements.usernameInput.value.trim();
  if (!username) {
    setStatus('Enter a Last.fm username first.', 'warning');
    return;
  }

  setRoute('input');
  disableLoading(true);
  setButtonText(elements.updateApi, 'Updating...');
  setProgress(true, 0.03, '', 'Checking for new plays');
  setStatus('');

  try {
    const baseDataset = await resolveUpdateBaseDataset(username);
    if (!baseDataset?.tracks?.length) {
      throw new Error(`Load or restore ${username} first so Graph FM knows where to resume from.`);
    }

    const latestTimestamp = baseDataset.tracks[baseDataset.tracks.length - 1]?.timestamp;
    if (!Number.isFinite(latestTimestamp)) {
      throw new Error(`Could not determine the latest saved scrobble for ${baseDataset.username}.`);
    }
    const overlapStartTimestamp = startOfUtcDayTimestamp(latestTimestamp);
    if (!Number.isFinite(overlapStartTimestamp)) {
      throw new Error(`Could not determine the last saved day for ${baseDataset.username}.`);
    }

    const recentTracks = await downloadScrobbles(username, {
      fromTimestamp: overlapStartTimestamp,
    });

    const mergedTracks = dedupeTracks([...(baseDataset.tracks || []), ...recentTracks]);
    const addedTracks = Math.max(0, mergedTracks.length - baseDataset.tracks.length);

    if (addedTracks === 0) {
      if (normalizeKey(state.dataset?.username) !== normalizeKey(baseDataset.username)) {
        applyDataset(baseDataset, 'browser');
      }
      setStatus('No new plays since last time.', 'success');
      return;
    }

    const existingGenresByArtist = { ...(baseDataset.genresByArtist || {}) };
    const newArtists = uniqueArtistsFromTracks(recentTracks).filter(
      (artist) => !existingGenresByArtist[normalizeKey(artist)],
    );

    let newGenresByArtist = {};
    if (newArtists.length) {
      setStatus('');
      newGenresByArtist = await loadGenresForArtists(newArtists);
    } else {
      setProgress(true, 0.94, '', 'Finishing');
    }

    const mergedDataset = sortDataset({
      ...baseDataset,
      genresByArtist: {
        ...existingGenresByArtist,
        ...newGenresByArtist,
      },
      tracks: mergedTracks,
      username: baseDataset.username,
    });

    applyDataset(mergedDataset, 'api');
    setStatus(`${formatNumber(addedTracks)} new plays added.`, 'success');

    if (elements.saveAfterLoad.checked) {
      setProgress(true, 0.995, '', 'Saving');
      await saveDataset(mergedDataset);
      setStatus(`${formatNumber(addedTracks)} new plays added.`, 'success');
    }
  } catch (error) {
    setStatus(error.message || 'Unable to update from Last.fm.', 'error');
  } finally {
    disableLoading(false);
    setButtonText(elements.updateApi, 'Get new plays');
    setProgress(false);
    void refreshSavedLookup();
  }
}

async function beginApiLoad() {
  if (state.isLoading) {
    return;
  }

  const username = elements.usernameInput.value.trim();
  if (!username) {
    setStatus('Enter a Last.fm username first.', 'warning');
    return;
  }

  setRoute('input');
  disableLoading(true);
  setButtonText(elements.loadApi, 'Loading...');
  setProgress(true, 0.03, '', 'Connecting');
  setStatus('');

  try {
    const dataset = sortDataset(await loadAllScrobbles(username));
    if (!dataset.tracks.length) {
      throw new Error(`${username} has no plays on Last.fm yet.`);
    }

    applyDataset(dataset, 'api');
    setStatus('');

    if (elements.saveAfterLoad.checked) {
      setProgress(true, 0.995, '', 'Saving');
      await saveDataset(dataset);
      setStatus('');
    }
  } catch (error) {
    setStatus(error.message || 'Unable to load plays.', 'error');
  } finally {
    disableLoading(false);
    setButtonText(elements.loadApi, 'Draw it');
    setProgress(false);
    void refreshSavedLookup();
  }
}

async function saveCurrentDataset() {
  if (!state.dataset?.tracks?.length) {
    setStatus('Load or restore a dataset before saving it.', 'warning');
    return;
  }

  try {
    setStatus('');
    await saveDataset(state.dataset);
    await refreshSavedLookup();
    setStatus('Saved on this device.', 'success');
  } catch (error) {
    setStatus(error.message || 'Unable to save the current dataset.', 'error');
  }
}

async function deleteCurrentDataset() {
  const username = elements.usernameInput.value.trim() || state.dataset?.username;
  if (!username) {
    setStatus('There is no saved user to delete.', 'warning');
    return;
  }

  const confirmed = window.confirm(`Delete the saved copy of ${username} from this device?`);
  if (!confirmed) {
    return;
  }

  try {
    await deleteDataset(username);
    await refreshSavedLookup();
    setStatus('Saved copy deleted.', 'success');

    if (normalizeKey(state.dataset?.username) === normalizeKey(username) && state.datasetSource === 'browser') {
      applyDataset(null, 'none');
    }
  } catch (error) {
    setStatus(error.message || `Unable to delete the saved snapshot for ${username}.`, 'error');
  }
}

function syncRouteFromHash() {
  const hashRoute = window.location.hash.replace('#', '');
  const validRoutes = Object.keys(ROUTE_META);
  const nextRoute = state.dataset && validRoutes.includes(hashRoute) ? hashRoute : 'input';
  setRoute(nextRoute);
}

function handleDateChange(changedField = '') {
  const earliest = elements.startDate.min || elements.finishDate.min || '';
  const latest = elements.finishDate.max || elements.startDate.max || '';
  const requestedStart =
    clampDateString(dateControlValueToIso(elements.startDate) || state.startDate || earliest, earliest, latest) || earliest;
  const requestedFinish =
    clampDateString(dateControlValueToIso(elements.finishDate) || state.finishDate || latest, earliest, latest) || latest;

  let nextStart = requestedStart;
  let nextFinish = requestedFinish;

  if (nextStart > nextFinish) {
    if (changedField === 'start') {
      nextFinish = nextStart;
    } else if (changedField === 'finish') {
      nextStart = nextFinish;
    } else {
      nextStart = earliest;
      nextFinish = latest;
    }
  }

  state.startDate = nextStart;
  state.finishDate = nextFinish;
  setDateControlDisplayValue(elements.startDate, state.startDate);
  setDateControlDisplayValue(elements.finishDate, state.finishDate);

  if (state.uniquedEndDate) {
    state.uniquedEndDate = clampDateString(state.uniquedEndDate, elements.uniquedEndDate.min, elements.uniquedEndDate.max);
    setDateControlDisplayValue(elements.uniquedEndDate, state.uniquedEndDate);
  }

  renderCurrentView();
}

function applyQuickDateRange(daysValue) {
  if (!state.dataset?.tracks?.length) {
    setStatus('Load a dataset before choosing a quick range.', 'warning');
    return;
  }

  const earliest = elements.startDate.min || timestampToDateInput(state.dataset.tracks[0].timestamp);
  const latest = elements.finishDate.max || timestampToDateInput(state.dataset.tracks[state.dataset.tracks.length - 1].timestamp);
  const nextFinish = clampDateString(state.finishDate || dateControlValueToIso(elements.finishDate) || latest, earliest, latest) || latest;
  const parsedDays = Number.parseInt(daysValue, 10);
  const requestedStart =
    daysValue === 'all' || !Number.isFinite(parsedDays)
      ? earliest
      : clampDateString(offsetDateInput(nextFinish, Math.max(parsedDays - 1, 0)) || earliest, earliest, nextFinish) || earliest;

  state.startDate = requestedStart;
  state.finishDate = nextFinish;
  setDateControlDisplayValue(elements.startDate, state.startDate);
  setDateControlDisplayValue(elements.finishDate, state.finishDate);
  stopTopTimePlayback();
  renderCurrentView();
}

function tryCommitDateRangeChange(changedField = '') {
  const control = changedField === 'finish' ? elements.finishDate : elements.startDate;
  if (!control || !state.dataset?.tracks?.length || !isCompleteDateInputValue(control)) {
    return;
  }

  handleDateChange(changedField);
}

function restoreDateRangeValue(changedField = '') {
  const control = changedField === 'finish' ? elements.finishDate : elements.startDate;
  const fallbackValue = changedField === 'finish' ? state.finishDate : state.startDate;
  restoreDateInputValue(control, fallbackValue);
}

function tryCommitRankCompareDate() {
  if (!state.dataset?.tracks?.length || !isCompleteDateInputValue(elements.rankCompareDate)) {
    return;
  }

  state.rankCompareDate = clampDateString(
    dateControlValueToIso(elements.rankCompareDate) || state.rankCompareDate,
    elements.rankCompareDate.min,
    elements.rankCompareDate.max,
  );
  setDateControlDisplayValue(elements.rankCompareDate, state.rankCompareDate);
  if (state.route === 'rankings') {
    renderRankings();
  }
}

function tryCommitUniquedEndDate() {
  if (!state.dataset?.tracks?.length || !isCompleteDateInputValue(elements.uniquedEndDate)) {
    return;
  }

  state.uniquedEndDate = clampDateString(
    dateControlValueToIso(elements.uniquedEndDate) || state.uniquedEndDate,
    elements.uniquedEndDate.min,
    elements.uniquedEndDate.max,
  );
  setDateControlDisplayValue(elements.uniquedEndDate, state.uniquedEndDate);
  if (state.route === 'uniqued') {
    renderUniqued();
  }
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

function installGlobalErrorHandlers() {
  window.addEventListener('error', (event) => {
    const message = event.error?.message || event.message || 'Unexpected browser error.';
    setStatus(message, 'error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    const message = event.reason?.message || `${event.reason || 'Unexpected promise rejection.'}`;
    setStatus(message, 'error');
  });
}

function wireEvents() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest('.graph-fullscreen-button[data-fullscreen-target]');
    if (!button) {
      return;
    }

    const targetId = button.dataset.fullscreenTarget || '';
    const target = targetId ? document.getElementById(targetId) : null;
    void toggleGraphFullscreen(target).catch(() => {});
  });

  const onFullscreenChange = () => {
    syncFullscreenButtons();
    if (state.route === 'input') {
      return;
    }

    window.setTimeout(() => {
      renderCurrentView();
    }, 60);
  };

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  elements.loaderForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void beginApiLoad();
  });

  elements.saveBrowser.addEventListener('click', () => {
    void saveCurrentDataset();
  });
  elements.updateApi.addEventListener('click', () => {
    void beginApiUpdate();
  });
  elements.deleteCurrent.addEventListener('click', () => {
    void deleteCurrentDataset();
  });
  elements.loadSaved.addEventListener('click', () => {
    void handleSavedRestore(elements.usernameInput.value.trim());
  });

  elements.accountRefresh.addEventListener('click', () => {
    elements.usernameInput.value = state.dataset?.username || elements.usernameInput.value;
    void beginApiUpdate();
  });
  elements.accountUser.addEventListener('click', () => {
    setRoute('input');
    elements.usernameInput.focus();
    elements.usernameInput.select();
  });
  for (const button of elements.homeRanges) {
    button.addEventListener('click', () => {
      state.homeRange = button.dataset.homeRange;
      renderOverview();
    });
  }

  wireMaskedDateControl(elements.startDate, {
    onBlur: () => {
      restoreDateRangeValue('start');
    },
    onChange: () => {
      tryCommitDateRangeChange('start');
    },
  });
  wireMaskedDateControl(elements.finishDate, {
    onBlur: () => {
      restoreDateRangeValue('finish');
    },
    onChange: () => {
      tryCommitDateRangeChange('finish');
    },
  });
  for (const button of elements.rangePresets) {
    button.addEventListener('click', () => {
      applyQuickDateRange(button.dataset.rangeDays || 'all');
    });
  }
  elements.usernameInput.addEventListener('input', () => {
    const username = elements.usernameInput.value.trim();
    window.GraphFmCloud?.setUsername?.(username);
    signal.tune(username);
    state.savedSnapshotAvailable = false;
    syncActionAvailability();
    void refreshSavedLookup();
  });
  elements.usernameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void beginApiLoad();
    }
  });

  elements.rankType.addEventListener('change', () => {
    state.rankType = elements.rankType.value;
    state.tableSorts.rankings = { direction: 'asc', key: 'finishRank' };
    if (state.route === 'rankings') {
      renderRankings();
    }
  });
  wireMaskedDateControl(elements.rankCompareDate, {
    onBlur: () => {
      restoreDateInputValue(elements.rankCompareDate, state.rankCompareDate);
    },
    onChange: () => {
      tryCommitRankCompareDate();
    },
  });

  elements.treemapLimit.addEventListener('change', () => {
    state.treemapLimit = Math.max(1, Number(elements.treemapLimit.value) || 50);
    state.treemapFocusGenre = '';
    if (state.route === 'treemap') {
      renderTreemapView();
    }
  });
  elements.treemapGrouping.addEventListener('change', () => {
    state.treemapGrouping = elements.treemapGrouping.value;
    state.treemapFocusGenre = '';
    if (state.route === 'treemap') {
      renderTreemapView();
    }
  });
  elements.treemapMode.addEventListener('change', () => {
    state.treemapMode = elements.treemapMode.value;
    if (state.route === 'treemap') {
      renderTreemapView();
    }
  });
  elements.treemapReset.addEventListener('click', () => {
    state.treemapFocusGenre = '';
    renderTreemapView();
  });

  elements.timelineTop.addEventListener('change', () => {
    state.timelineTop = Math.max(1, Number(elements.timelineTop.value) || 10);
    if (state.route === 'timeline') {
      renderTimeline();
    }
  });
  elements.timelinePeriod.addEventListener('change', () => {
    state.timelinePeriod = elements.timelinePeriod.value;
    if (state.route === 'timeline') {
      renderTimeline();
    }
  });

  elements.topTimeType.addEventListener('change', () => {
    state.topTimeType = elements.topTimeType.value;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimeTop.addEventListener('change', () => {
    state.topTimeTop = Math.min(TOP_TIME_MAX_ITEMS, Math.max(1, Number(elements.topTimeTop.value) || 5));
    elements.topTimeTop.value = `${state.topTimeTop}`;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimePeriod.addEventListener('change', () => {
    state.topTimePeriod = elements.topTimePeriod.value;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimeMode.addEventListener('change', () => {
    state.topTimeMode = elements.topTimeMode.value;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimeWindow.addEventListener('change', () => {
    state.topTimeWindow = elements.topTimeWindow.value;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimeSpeed.addEventListener('change', () => {
    state.topTimeSpeed = normalizeTopTimeSpeed(elements.topTimeSpeed.value);
    elements.topTimeSpeed.value = `${state.topTimeSpeed}`;
    if (state.route === 'top-time') {
      renderTopTime();
    }
  });
  elements.topTimePlay.addEventListener('click', () => {
    const animation = getTopTimeAnimation();
    const frameCount = animation?.frames?.length || 0;

    if (frameCount <= 1) {
      syncTopTimePlaybackButton(frameCount);
      return;
    }

    if (state.topTimePlaying) {
      stopTopTimePlayback();
      syncTopTimePlaybackButton(frameCount);
      return;
    }

    if (state.topTimeFrameIndex >= frameCount - 1) {
      state.topTimeFrameIndex = 0;
    }

    state.topTimePlaying = true;
    renderTopTime();
  });
  elements.topTimeScrubber.addEventListener('input', () => {
    stopTopTimePlayback();
    const maxFrame = Math.max(0, Number(elements.topTimeScrubber.max) || 0);
    state.topTimeFrameIndex = Math.max(0, Math.min(Number(elements.topTimeScrubber.value) || 0, maxFrame));
    renderTopTime();
  });

  elements.statsPeriod.addEventListener('change', () => {
    state.statsPeriod = elements.statsPeriod.value;
    if (state.route === 'stats') {
      renderStats();
    }
  });

  elements.incrementSize.addEventListener('change', () => {
    state.incrementSize = normalizeIncrementSize(elements.incrementSize.value);
    elements.incrementSize.value = `${state.incrementSize}`;
    if (state.route === 'increment') {
      renderIncrementAnalysis();
    }
  });
  elements.incrementIncludeZero.addEventListener('change', () => {
    state.incrementIncludeZero = elements.incrementIncludeZero.checked;
    if (state.route === 'increment') {
      renderIncrementAnalysis();
    }
  });

  elements.achieverThreshold.addEventListener('change', () => {
    state.achieverThreshold = Math.max(1, Number(elements.achieverThreshold.value) || 100);
    elements.achieverThreshold.value = `${state.achieverThreshold}`;
    if (state.route === 'achievers') {
      renderAchievers();
    }
  });

  elements.uniquedMode.addEventListener('change', () => {
    state.uniquedMode = elements.uniquedMode.value;
    if (state.route === 'uniqued') {
      renderUniqued();
    }
  });
  elements.uniquedTop.addEventListener('change', () => {
    state.uniquedTop = Math.max(1, Number(elements.uniquedTop.value) || 50);
    elements.uniquedTop.value = `${state.uniquedTop}`;
    if (state.route === 'uniqued') {
      renderUniqued();
    }
  });
  wireMaskedDateControl(elements.uniquedEndDate, {
    onBlur: () => {
      restoreDateInputValue(elements.uniquedEndDate, state.uniquedEndDate);
    },
    onChange: () => {
      tryCommitUniquedEndDate();
    },
  });

  const onSortClick = (tableName) => (event) => {
    const button = event.target.closest('button[data-table-sort][data-sort-key]');
    if (!button) {
      return;
    }

    setTableSort(tableName, button.dataset.sortKey);

    if (tableName === 'rankings') {
      renderRankings();
      return;
    }

    if (tableName === 'achievers') {
      renderAchievers();
      return;
    }

    if (tableName === 'uniqued') {
      renderUniqued();
    }
  };

  elements.rankHead.addEventListener('click', onSortClick('rankings'));
  elements.achieverHead.addEventListener('click', onSortClick('achievers'));
  elements.uniquedHead.addEventListener('click', onSortClick('uniqued'));

  for (const button of elements.routeButtons) {
    button.addEventListener('click', () => {
      setRoute(button.dataset.route);
    });
  }

  window.addEventListener('hashchange', syncRouteFromHash);
  window.addEventListener('resize', () => {
    moveNeedle();
    renderCurrentView();
  });
  void document.fonts?.ready.then(moveNeedle);
}

async function init() {
  installGlobalErrorHandlers();
  wireEvents();
  syncFullscreenButtons();
  syncActionAvailability();
  updateHero();
  updateAccount();
  renderOverview();

  try {
    const activeDataset = await getActiveDataset();
    if (activeDataset) {
      applyDataset(sortDataset(activeDataset), 'browser');
      setStatus('');
    }
  } catch (error) {
    setStatus(error.message || 'Unable to restore the last saved browser snapshot.', 'error');
  }

  syncRouteFromHash();
  document.body.removeAttribute('data-boot');
  void refreshSavedLookup();

  try {
    const health = await fetchHealth();
    if (!health.apiKeyConfigured) {
      setStatus('The server is running, but API_KEY is still empty in .env.', 'warning');
    }
  } catch (error) {
    setStatus(error.message || 'Unable to reach the local server.', 'error');
  }
}

void init();
