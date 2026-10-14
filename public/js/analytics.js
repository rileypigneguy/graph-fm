import { predeterminedGenreForArtist } from './corrections.js';
import { normalizeKey } from './storage.js';

const DAY_SECONDS = 60 * 60 * 24;
const DAY_MS = DAY_SECONDS * 1000;
const ROLLING_WINDOWS = {
  day: 1,
  month: 30,
  quarter: 90,
  week: 7,
  year: 365,
};
const PARENT_GENRE_RULES = [
  {
    label: 'Hip-hop',
    patterns: [
      /\bhip[ -]?hop\b/iu,
      /\brap\b/iu,
      /\btrap\b/iu,
      /\bdrill\b/iu,
      /\bgrime\b/iu,
      /boom bap/iu,
      /cloud rap/iu,
      /phonk/iu,
      /memphis/iu,
      /jazz rap/iu,
      /lo-?fi/iu,
      /plugg/iu,
      /\brage\b/iu,
      /west coast/iu,
      /southern hip hop/iu,
      /horrorcore/iu,
      /turntablism/iu,
    ],
  },
  {
    label: 'Electronic',
    patterns: [
      /\belectronic\b/iu,
      /electronica/iu,
      /\bhouse\b/iu,
      /techno/iu,
      /\bambient\b/iu,
      /\bidm\b/iu,
      /downtempo/iu,
      /trip-hop/iu,
      /drum and bass/iu,
      /synth/iu,
      /chillout/iu,
      /\bdance\b/iu,
      /dubstep/iu,
      /breakcore/iu,
      /\bjungle\b/iu,
      /vaporwave/iu,
      /dariacore/iu,
      /hardstyle/iu,
      /\btrance\b/iu,
      /uk bass/iu,
      /witch house/iu,
    ],
  },
  {
    label: 'Rock',
    patterns: [
      /\brock\b/iu,
      /\bpunk\b/iu,
      /grunge/iu,
      /shoegaze/iu,
      /\bemo\b/iu,
      /new wave/iu,
      /\bmetal\b/iu,
      /slowcore/iu,
      /post-punk/iu,
      /hardcore/iu,
      /indie rock/iu,
      /\balternative\b/iu,
      /psychobilly/iu,
      /progressive rock/iu,
      /art rock/iu,
    ],
  },
  {
    label: 'Pop',
    patterns: [
      /\bpop\b/iu,
      /hyperpop/iu,
      /electropop/iu,
      /art pop/iu,
      /dream pop/iu,
      /bedroom pop/iu,
      /chamber pop/iu,
      /\bj-pop\b/iu,
      /\bk-pop\b/iu,
      /indie pop/iu,
      /synthpop/iu,
    ],
  },
  {
    label: 'R&B / Soul / Funk',
    patterns: [/\brnb\b/iu, /\br&b\b/iu, /\bsoul\b/iu, /\bfunk\b/iu, /neo[ -]?soul/iu, /afrobeat/iu, /disco/iu, /\bblues\b/iu],
  },
  {
    label: 'Folk / Country',
    patterns: [/\bfolk\b/iu, /country/iu, /americana/iu, /singer-songwriter/iu, /acoustic/iu, /bluegrass/iu, /folktronica/iu],
  },
  {
    label: 'Jazz',
    patterns: [/\bjazz\b/iu, /bossa nova/iu, /\bswing\b/iu, /bebop/iu, /\blounge\b/iu, /free jazz/iu],
  },
  {
    label: 'Reggae / Dub',
    patterns: [/\breggae\b/iu, /\bdub\b/iu, /dancehall/iu, /\bska\b/iu],
  },
  {
    label: 'Classical / Minimalism',
    patterns: [/\bclassical\b/iu, /minimalism/iu, /\bpiano\b/iu, /composer/iu],
  },
];

function compareLabels(left, right) {
  return `${left || ''}`.localeCompare(`${right || ''}`, undefined, { sensitivity: 'base' });
}

function normalizeText(value, fallback = '') {
  const cleaned = `${value || ''}`.replace(/\s+/gu, ' ').trim();
  return cleaned || fallback;
}

function cloneDate(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date) {
  const day = date.getDay();
  const distanceFromMonday = (day + 6) % 7;
  const result = startOfDay(date);
  result.setDate(result.getDate() - distanceFromMonday);
  return result;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfQuarter(date) {
  const quarterMonth = Math.floor(date.getMonth() / 3) * 3;
  return new Date(date.getFullYear(), quarterMonth, 1);
}

function startOfYear(date) {
  return new Date(date.getFullYear(), 0, 1);
}

function bucketStart(date, period) {
  if (period === 'week') {
    return startOfWeek(date);
  }

  if (period === 'month') {
    return startOfMonth(date);
  }

  if (period === 'quarter') {
    return startOfQuarter(date);
  }

  if (period === 'year') {
    return startOfYear(date);
  }

  return startOfDay(date);
}

function advanceBucket(date, period) {
  const result = cloneDate(date);

  if (period === 'week') {
    result.setDate(result.getDate() + 7);
    return result;
  }

  if (period === 'month') {
    result.setMonth(result.getMonth() + 1);
    return result;
  }

  if (period === 'quarter') {
    result.setMonth(result.getMonth() + 3);
    return result;
  }

  if (period === 'year') {
    result.setFullYear(result.getFullYear() + 1);
    return result;
  }

  result.setDate(result.getDate() + 1);
  return result;
}

function buildBucketRange(startDate, endDate, period) {
  const buckets = [];
  let cursor = bucketStart(startDate, period);
  const last = bucketStart(endDate, period);

  while (cursor.getTime() <= last.getTime()) {
    buckets.push(cloneDate(cursor));
    cursor = advanceBucket(cursor, period);
  }

  return buckets;
}

function entityKey(parts) {
  return parts.map((part) => normalizeKey(part)).join('::');
}

function trackDate(track) {
  return new Date(Number(track?.timestamp || 0) * 1000);
}

function genreRecordForArtist(artist, genresByArtist) {
  const artistKey = normalizeKey(artist);
  const record = genresByArtist?.[artistKey] || null;
  if (record?.genre) {
    return record;
  }

  const predetermined = predeterminedGenreForArtist(artist);
  if (predetermined) {
    return {
      artist,
      genre: predetermined,
      tags: [{ count: 1, name: predetermined }],
    };
  }

  return {
    artist,
    genre: 'untagged',
    tags: [],
  };
}

function genreForTrack(track, genresByArtist) {
  return labelTag(genreRecordForArtist(track.artist, genresByArtist).genre || 'untagged');
}

function genreTagsForArtist(artist, genresByArtist) {
  return genreRecordForArtist(artist, genresByArtist).tags || [];
}

export function parentGenreForGenre(genre) {
  const safeGenre = normalizeText(genre, 'Untagged');
  for (const rule of PARENT_GENRE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(safeGenre))) {
      return rule.label;
    }
  }

  if (safeGenre === 'Untagged') {
    return 'Untagged';
  }

  return 'Other';
}

function comparisonDescriptor(type, track, genresByArtist) {
  const safeType = `${type || 'artist'}`.toLowerCase();
  if (safeType === 'album') {
    return {
      key: entityKey([track.artist, track.album || 'Unknown Album']),
      label: normalizeText(track.album, 'Unknown Album'),
      secondary: track.artist,
    };
  }

  if (safeType === 'track') {
    return {
      key: entityKey([track.artist, track.track || 'Unknown Track']),
      label: normalizeText(track.track, 'Unknown Track'),
      secondary: track.artist,
    };
  }

  if (safeType === 'genre') {
    const genre = genreForTrack(track, genresByArtist);
    return {
      key: normalizeKey(genre),
      label: genre,
      secondary: '',
    };
  }

  if (safeType === 'parentgenre') {
    const parentGenre = parentGenreForGenre(genreForTrack(track, genresByArtist));
    return {
      key: normalizeKey(parentGenre),
      label: parentGenre,
      secondary: '',
    };
  }

  return {
    key: normalizeKey(track.artist),
    label: track.artist,
    secondary: '',
  };
}

function rankEntries(entries) {
  return entries
    .sort((left, right) => right.count - left.count || compareLabels(left.label, right.label) || compareLabels(left.secondary, right.secondary))
    .map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
}

function countEntitiesUpTo(tracks, endTimestamp, type, genresByArtist) {
  const counts = new Map();
  const safeType = `${type || 'artist'}`.toLowerCase();
  const isGenreLike = safeType === 'genre' || safeType === 'parentgenre';

  for (const track of tracks) {
    if (track.timestamp > endTimestamp) {
      continue;
    }

    const descriptor = comparisonDescriptor(type, track, genresByArtist);
    if (!descriptor.key) {
      continue;
    }

    const current = counts.get(descriptor.key);
    if (current) {
      current.count += 1;
      if (isGenreLike) {
        current.artistKeys.add(normalizeKey(track.artist));
      }
      continue;
    }

    counts.set(descriptor.key, {
      artistKeys: isGenreLike ? new Set([normalizeKey(track.artist)]) : null,
      count: 1,
      key: descriptor.key,
      label: descriptor.label,
      secondary: descriptor.secondary,
    });
  }

  return rankEntries([...counts.values()]);
}

function countEntitiesInWindow(tracks, startTimestamp, finishTimestamp, type, genresByArtist) {
  const windowTracks = tracksInWindow(tracks, startTimestamp, finishTimestamp);
  const counts = new Map();
  const safeType = `${type || 'artist'}`.toLowerCase();
  const isGenreLike = safeType === 'genre' || safeType === 'parentgenre';

  for (const track of windowTracks) {
    const descriptor = comparisonDescriptor(type, track, genresByArtist);
    if (!descriptor.key) {
      continue;
    }

    const current = counts.get(descriptor.key);
    if (current) {
      current.count += 1;
      if (isGenreLike) {
        current.artistKeys.add(normalizeKey(track.artist));
      }
      continue;
    }

    counts.set(descriptor.key, {
      artistKeys: isGenreLike ? new Set([normalizeKey(track.artist)]) : null,
      count: 1,
      key: descriptor.key,
      label: descriptor.label,
      secondary: descriptor.secondary,
    });
  }

  return rankEntries([...counts.values()]);
}

function sumCounts(entries) {
  return entries.reduce((total, entry) => total + Number(entry.count || 0), 0);
}

function filterTracksToTimestamp(tracks, endTimestamp) {
  if (!Number.isFinite(endTimestamp)) {
    return [...tracks];
  }

  return tracks.filter((track) => track.timestamp <= endTimestamp);
}

export function tracksInWindow(tracks, startTimestamp, finishTimestamp) {
  const safeStart = Number.isFinite(startTimestamp) ? startTimestamp : Number.NEGATIVE_INFINITY;
  const safeFinish = Number.isFinite(finishTimestamp) ? finishTimestamp : Number.POSITIVE_INFINITY;

  if (safeStart > safeFinish) {
    return [];
  }

  return tracks.filter((track) => track.timestamp >= safeStart && track.timestamp <= safeFinish);
}

export function sortTracksAscending(tracks) {
  return [...tracks].sort(
    (left, right) =>
      left.timestamp - right.timestamp ||
      compareLabels(left.artist, right.artist) ||
      compareLabels(left.track, right.track),
  );
}

export function dedupeTracks(tracks) {
  const seen = new Set();
  const ordered = sortTracksAscending(tracks);

  return ordered.filter((track) => {
    const key = [track.timestamp, normalizeKey(track.artist), normalizeKey(track.track), normalizeKey(track.album)].join('::');
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

export function summarizeDataset(dataset) {
  const tracks = Array.isArray(dataset?.tracks) ? dataset.tracks : [];
  if (!tracks.length) {
    return {
      averagePerDay: 0,
      earliestTimestamp: null,
      latestTimestamp: null,
      scrobbleCount: 0,
      topArtists: [],
      uniqueArtists: 0,
    };
  }

  const uniqueArtists = new Set(tracks.map((track) => normalizeKey(track.artist))).size;
  const earliestTimestamp = tracks[0].timestamp;
  const latestTimestamp = tracks[tracks.length - 1].timestamp;
  const spanDays = Math.max((latestTimestamp - earliestTimestamp) / DAY_SECONDS, 1);

  return {
    averagePerDay: tracks.length / spanDays,
    earliestTimestamp,
    latestTimestamp,
    scrobbleCount: tracks.length,
    topArtists: topArtistsOverall(tracks, 10),
    uniqueArtists,
  };
}

export function summarizeWindow(tracks, genresByArtist) {
  if (!tracks.length) {
    return {
      scrobbles: 0,
      uniqueAlbums: 0,
      uniqueArtists: 0,
      uniqueGenres: 0,
      uniqueTracks: 0,
    };
  }

  return {
    scrobbles: tracks.length,
    uniqueAlbums: new Set(tracks.map((track) => entityKey([track.artist, track.album || 'Unknown Album']))).size,
    uniqueArtists: new Set(tracks.map((track) => normalizeKey(track.artist))).size,
    uniqueGenres: new Set(tracks.map((track) => normalizeKey(genreForTrack(track, genresByArtist)))).size,
    uniqueTracks: new Set(tracks.map((track) => entityKey([track.artist, track.track || 'Unknown Track']))).size,
  };
}

export function topArtistsOverall(tracks, limit = 10) {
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

  return [...counts.values()]
    .sort((left, right) => right.count - left.count || compareLabels(left.artist, right.artist))
    .slice(0, limit);
}

export function dateInputToEndTimestamp(dateInput) {
  if (!dateInput) {
    return null;
  }

  const date = new Date(`${dateInput}T23:59:59`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return Math.floor(date.getTime() / 1000);
}

export function timestampToDateInput(timestamp) {
  if (!timestamp) {
    return '';
  }

  const date = new Date(timestamp * 1000);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildComparison(dataset, startTimestamp, finishTimestamp, type = 'artist', options = {}) {
  const tracks = Array.isArray(dataset?.tracks) ? dataset.tracks : [];
  const genresByArtist = dataset?.genresByArtist || {};
  if (!tracks.length) {
    return null;
  }

  if (!Number.isFinite(startTimestamp) || !Number.isFinite(finishTimestamp)) {
    return {
      error: 'Choose both a start date and a finish date.',
    };
  }

  if (startTimestamp > finishTimestamp) {
    return {
      error: 'Start date must be on or before finish date.',
    };
  }

  const safeWindowStart = Number.isFinite(options.windowStartTimestamp) ? options.windowStartTimestamp : startTimestamp;
  const finishCounts = countEntitiesUpTo(tracks, finishTimestamp, type, genresByArtist);
  const startCounts = countEntitiesUpTo(tracks, startTimestamp, type, genresByArtist);
  const periodCounts = countEntitiesInWindow(tracks, safeWindowStart, finishTimestamp, type, genresByArtist);
  const finishByKey = new Map(finishCounts.map((entry) => [entry.key, entry]));
  const startByKey = new Map(startCounts.map((entry) => [entry.key, entry]));
  const periodByKey = new Map(periodCounts.map((entry) => [entry.key, entry]));
  const finishUniverseSize = finishCounts.length;

  const rows = [...finishByKey.values()].map((finish) => {
    const start = startByKey.get(finish.key) || null;
    const period = periodByKey.get(finish.key) || null;
    const inferredStartRank = start?.rank || finishUniverseSize;
    const isGenre = `${type}`.toLowerCase() === 'genre';
    const startCount = start?.count || 0;
    const playDelta = finish.count - startCount;

    return {
      artistCount: isGenre ? finish.artistKeys?.size || 0 : null,
      finishCount: finish.count,
      finishRank: finish.rank,
      isNew: !start,
      item: finish.label,
      key: finish.key,
      label: finish.label,
      periodCount: period?.count || 0,
      playDelta,
      rankDelta: inferredStartRank - finish.rank,
      secondary: finish.secondary,
      scrobblePercentIncrease: startCount > 0 ? (playDelta / startCount) * 100 : Number.NEGATIVE_INFINITY,
      startCount,
      startRank: start?.rank || null,
      startRankForDelta: inferredStartRank,
    };
  });
  const rankGrowthRows = [];
  const rankGrowthLimit = Math.min(500, startCounts.length, finishCounts.length);
  for (let index = 0; index < rankGrowthLimit; index += 1) {
    const start = startCounts[index];
    const finish = finishCounts[index];
    if (!start || !finish || start.count < 10) {
      break;
    }

    rankGrowthRows.push({
      finishCount: finish.count,
      finishLabel: finish.label,
      percentIncrease: ((finish.count - start.count) / start.count) * 100,
      rank: index + 1,
      startCount: start.count,
      startLabel: start.label,
    });
  }

  return {
    activeItems: finishCounts.length,
    finishSnapshot: { timestamp: finishTimestamp },
    finishTotalPlays: sumCounts(finishCounts),
    periodTotalPlays: sumCounts(periodCounts),
    playsAddedInRange: sumCounts(finishCounts) - sumCounts(startCounts),
    rankGrowthRows,
    rows,
    startSnapshot: { timestamp: startTimestamp },
    startTotalPlays: sumCounts(startCounts),
    type: `${type}`.toLowerCase(),
    windowStartTimestamp: safeWindowStart,
  };
}

export function buildDateComparison(dataset, startTimestamp, finishTimestamp) {
  return buildComparison(dataset, startTimestamp, finishTimestamp, 'artist');
}

export function buildTreemapTree(periodData, artistTagsByKey, options = {}) {
  if (!periodData || periodData.error) {
    return null;
  }

  const { groupBy = 'genre', limit = Number.POSITIVE_INFINITY } = options;
  const groups = new Map();
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Number(limit)) : Number.POSITIVE_INFINITY;
  const tagLookup =
    artistTagsByKey instanceof Map
      ? artistTagsByKey
      : new Map(Object.entries(artistTagsByKey || {}));

  for (const row of periodData.rows) {
    const tileValue = Number(row.periodCount || 0);
    if (!tileValue || row.finishRank === null || row.finishRank > safeLimit) {
      continue;
    }

    const record = tagLookup.get(normalizeKey(row.label));
    const genreName = labelTag(record?.genre || 'untagged');
    const groupName = groupBy === 'parent' ? parentGenreForGenre(genreName) : genreName;
    const currentGroup = groups.get(groupName) || {
      children: [],
      name: groupName,
      value: 0,
    };

    currentGroup.children.push({
      finishCount: row.finishCount,
      finishRank: row.finishRank,
      genre: genreName,
      isNew: row.isNew,
      name: row.label,
      periodCount: tileValue,
      playDelta: row.playDelta,
      rankDelta: row.rankDelta,
      startCount: row.startCount,
      startRank: row.startRank,
      tags: record?.tags || genreTagsForArtist(row.label, Object.fromEntries(tagLookup.entries())),
      value: tileValue,
    });
    currentGroup.value += tileValue;
    groups.set(groupName, currentGroup);
  }

  const children = [...groups.values()]
    .map((group) => ({
      ...group,
      children: group.children.sort((left, right) => right.value - left.value || compareLabels(left.name, right.name)),
    }))
    .sort((left, right) => right.value - left.value || compareLabels(left.name, right.name));

  return {
    children,
    name: groupBy === 'parent' ? 'Parent Genres' : 'Genres',
    value: children.reduce((total, group) => total + group.value, 0),
  };
}

function createGenrePalette(keys) {
  const palette = [
    '#c5432b',
    '#717b56',
    '#b98c40',
    '#6b7f8f',
    '#906679',
    '#b75c3b',
    '#44766b',
    '#8b9162',
    '#9a4f43',
    '#8d9fac',
    '#aa897c',
    '#a8a172',
  ];

  return Object.fromEntries(keys.map((key, index) => [key, palette[index % palette.length]]));
}

function getSeriesPointDate(track, period) {
  return bucketStart(trackDate(track), period);
}

function emptyMetricBucket(date) {
  return {
    date,
    scrobbles: 0,
    tracks: [],
    uniqueAlbums: new Set(),
    uniqueArtists: new Set(),
    uniqueGenres: new Set(),
    uniqueTracks: new Set(),
  };
}

export function buildListeningStats(dataset, period = 'day', startTimestamp = null, finishTimestamp = null) {
  const tracks = tracksInWindow(Array.isArray(dataset?.tracks) ? dataset.tracks : [], startTimestamp, finishTimestamp);
  if (!tracks.length) {
    return null;
  }

  const genresByArtist = dataset?.genresByArtist || {};
  const sorted = sortTracksAscending(tracks);
  const firstDate = trackDate(sorted[0]);
  const lastDate = trackDate(sorted[sorted.length - 1]);
  const bucketDates = buildBucketRange(firstDate, lastDate, period);
  const metricsByBucketKey = new Map(bucketDates.map((date) => [date.getTime(), emptyMetricBucket(date)]));

  for (const track of sorted) {
    const bucketDate = getSeriesPointDate(track, period);
    const bucket = metricsByBucketKey.get(bucketDate.getTime()) || emptyMetricBucket(bucketDate);
    bucket.scrobbles += 1;
    bucket.tracks.push(track);
    bucket.uniqueArtists.add(normalizeKey(track.artist));
    bucket.uniqueAlbums.add(entityKey([track.artist, track.album || 'Unknown Album']));
    bucket.uniqueTracks.add(entityKey([track.artist, track.track || 'Unknown Track']));
    bucket.uniqueGenres.add(normalizeKey(genreForTrack(track, genresByArtist)));
    metricsByBucketKey.set(bucketDate.getTime(), bucket);
  }

  const periodicBuckets = bucketDates.map((date) => {
    const bucket = metricsByBucketKey.get(date.getTime()) || emptyMetricBucket(date);
    return {
      date,
      scrobbles: bucket.scrobbles,
      uniqueAlbums: bucket.uniqueAlbums.size,
      uniqueArtists: bucket.uniqueArtists.size,
      uniqueGenres: bucket.uniqueGenres.size,
      uniqueTracks: bucket.uniqueTracks.size,
    };
  });

  const seenArtists = new Set();
  const seenAlbums = new Set();
  const seenTracks = new Set();
  const seenGenres = new Set();
  let scrobbleTotal = 0;
  const cumulativeBuckets = bucketDates.map((date) => {
    const bucket = metricsByBucketKey.get(date.getTime()) || emptyMetricBucket(date);
    scrobbleTotal += bucket.scrobbles;
    for (const artistKey of bucket.uniqueArtists) {
      seenArtists.add(artistKey);
    }
    for (const albumKey of bucket.uniqueAlbums) {
      seenAlbums.add(albumKey);
    }
    for (const trackKey of bucket.uniqueTracks) {
      seenTracks.add(trackKey);
    }
    for (const genreKey of bucket.uniqueGenres) {
      seenGenres.add(genreKey);
    }

    return {
      date,
      scrobbles: scrobbleTotal,
      uniqueAlbums: seenAlbums.size,
      uniqueArtists: seenArtists.size,
      uniqueGenres: seenGenres.size,
      uniqueTracks: seenTracks.size,
    };
  });

  return {
    cumulative: cumulativeBuckets,
    period,
    periodic: periodicBuckets,
    summary: summarizeWindow(sorted, genresByArtist),
  };
}

function entityBucketRecords(tracks, period, type, genresByArtist, options = {}) {
  const sorted = sortTracksAscending(tracks);
  const firstDate = options.rangeStartDate instanceof Date ? cloneDate(options.rangeStartDate) : trackDate(sorted[0]);
  const lastDate = options.rangeEndDate instanceof Date ? cloneDate(options.rangeEndDate) : trackDate(sorted[sorted.length - 1]);
  const bucketDates = buildBucketRange(firstDate, lastDate, period);
  const buckets = new Map(bucketDates.map((date) => [date.getTime(), { counts: new Map(), date }]));

  for (const track of sorted) {
    const bucketDate = getSeriesPointDate(track, period);
    const descriptor = comparisonDescriptor(type, track, genresByArtist);
    if (!descriptor.key) {
      continue;
    }

    const bucket = buckets.get(bucketDate.getTime()) || { counts: new Map(), date: bucketDate };
    const current = bucket.counts.get(descriptor.key);
    if (current) {
      current.count += 1;
    } else {
      bucket.counts.set(descriptor.key, {
        count: 1,
        key: descriptor.key,
        label: descriptor.label,
        secondary: descriptor.secondary,
      });
    }
    buckets.set(bucketDate.getTime(), bucket);
  }

  return bucketDates.map((date) => buckets.get(date.getTime()) || { counts: new Map(), date });
}

function applyEntityCountDelta(targetCounts, sourceCounts, direction = 1) {
  for (const entry of sourceCounts.values()) {
    const current = targetCounts.get(entry.key);
    const nextCount = (current?.count || 0) + entry.count * direction;

    if (nextCount > 0) {
      targetCounts.set(entry.key, {
        count: nextCount,
        key: entry.key,
        label: entry.label,
        secondary: entry.secondary,
      });
    } else {
      targetCounts.delete(entry.key);
    }
  }
}

function rankEntityCountMap(counts) {
  return rankEntries(
    [...counts.values()].map((entry) => ({
      count: entry.count,
      key: entry.key,
      label: entry.label,
      secondary: entry.secondary,
    })),
  );
}

function shiftDateByPeriod(date, period, amount) {
  const result = cloneDate(date);
  const safeAmount = Number(amount) || 0;

  if (period === 'week') {
    result.setDate(result.getDate() + safeAmount * 7);
    return result;
  }

  if (period === 'month') {
    result.setMonth(result.getMonth() + safeAmount);
    return result;
  }

  if (period === 'quarter') {
    result.setMonth(result.getMonth() + safeAmount * 3);
    return result;
  }

  if (period === 'year') {
    result.setFullYear(result.getFullYear() + safeAmount);
    return result;
  }

  result.setDate(result.getDate() + safeAmount);
  return result;
}

function stableColorForKey(key) {
  let hash = 0;

  for (const character of `${key || ''}`) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }

  const hue = Math.abs(hash) % 360;
  const saturation = 64 + (Math.abs(hash >> 5) % 12);
  const lightness = 54 + (Math.abs(hash >> 11) % 10);
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

function createStableItemPalette(keys) {
  return Object.fromEntries(keys.map((key) => [key, stableColorForKey(key)]));
}

export function buildTopItemsAnimation(dataset, options = {}) {
  const {
    finishTimestamp = null,
    mode = 'cumulative',
    period = 'month',
    rollingWindowPeriod = 'year',
    startTimestamp = null,
    topCount = 5,
    type = 'artist',
  } = options;
  const tracks = Array.isArray(dataset?.tracks) ? dataset.tracks : [];
  if (!tracks.length) {
    return null;
  }

  if (!Number.isFinite(startTimestamp) || !Number.isFinite(finishTimestamp)) {
    return {
      error: 'Choose both a start date and a finish date.',
    };
  }

  if (startTimestamp > finishTimestamp) {
    return {
      error: 'Start date must be on or before finish date.',
    };
  }

  const windowTracks = tracksInWindow(tracks, startTimestamp, finishTimestamp);
  if (!windowTracks.length) {
    return {
      error: 'No scrobbles fall inside the selected window.',
    };
  }

  const safeMode = `${mode || 'cumulative'}`.toLowerCase();
  const safeTopCount = Math.min(50, Math.max(1, Number(topCount) || 5));
  const safeType = `${type || 'artist'}`.toLowerCase();
  const safeRollingWindow = `${rollingWindowPeriod || 'year'}`.toLowerCase();
  const genresByArtist = dataset?.genresByArtist || {};
  const rangeStartDate = bucketStart(new Date(startTimestamp * 1000), period);
  const rangeEndDate = bucketStart(new Date(finishTimestamp * 1000), period);
  const buckets = entityBucketRecords(windowTracks, period, safeType, genresByArtist, {
    rangeEndDate,
    rangeStartDate,
  });
  const frames = [];
  const keyTotals = new Map();

  if (safeMode === 'rolling') {
    const activeCounts = new Map();
    const queue = [];

    for (const bucket of buckets) {
      queue.push(bucket);
      applyEntityCountDelta(activeCounts, bucket.counts, 1);
      const windowStartDate = bucketStart(shiftDateByPeriod(bucket.date, safeRollingWindow, -1), period);

      while (queue.length && queue[0].date.getTime() < windowStartDate.getTime()) {
        const removed = queue.shift();
        applyEntityCountDelta(activeCounts, removed.counts, -1);
      }

      if (windowStartDate.getTime() < rangeStartDate.getTime()) {
        continue;
      }

      const ranked = rankEntityCountMap(activeCounts);
      const entries = ranked.slice(0, safeTopCount);
      for (const entry of entries) {
        keyTotals.set(entry.key, (keyTotals.get(entry.key) || 0) + entry.count);
      }

      frames.push({
        date: bucket.date,
        entries,
        totalCount: sumCounts(ranked),
        windowEndDate: bucket.date,
        windowStartDate,
      });
    }
  } else {
    const cumulativeCounts = new Map();
    const firstBucketDate = buckets[0]?.date || null;

    for (const bucket of buckets) {
      applyEntityCountDelta(cumulativeCounts, bucket.counts, 1);
      const ranked = rankEntityCountMap(cumulativeCounts);
      const entries = ranked.slice(0, safeTopCount);
      for (const entry of entries) {
        keyTotals.set(entry.key, (keyTotals.get(entry.key) || 0) + entry.count);
      }

      frames.push({
        date: bucket.date,
        entries,
        totalCount: sumCounts(ranked),
        windowEndDate: bucket.date,
        windowStartDate: firstBucketDate || bucket.date,
      });
    }
  }

  const keys = [...keyTotals.entries()]
    .sort((left, right) => right[1] - left[1] || compareLabels(left[0], right[0]))
    .map(([key]) => key);

  if (!frames.length) {
    return {
      error:
        safeMode === 'rolling'
          ? `Choose a range with at least one full ${periodLabel(safeRollingWindow).toLowerCase()} window inside it.`
          : 'No ranked frames are available for the selected range.',
    };
  }

  return {
    colors: createStableItemPalette(keys),
    frames,
    mode: safeMode,
    period,
    rollingWindowPeriod: safeRollingWindow,
    topCount: safeTopCount,
    type: safeType,
  };
}

function genreBucketRecords(tracks, period, genresByArtist) {
  const sorted = sortTracksAscending(tracks);
  const firstDate = trackDate(sorted[0]);
  const lastDate = trackDate(sorted[sorted.length - 1]);
  const bucketDates = buildBucketRange(firstDate, lastDate, period);
  const buckets = new Map(bucketDates.map((date) => [date.getTime(), { date, counts: new Map() }]));

  for (const track of sorted) {
    const bucketDate = getSeriesPointDate(track, period);
    const bucket = buckets.get(bucketDate.getTime()) || { date: bucketDate, counts: new Map() };
    const genre = genreForTrack(track, genresByArtist);
    bucket.counts.set(genre, (bucket.counts.get(genre) || 0) + 1);
    buckets.set(bucketDate.getTime(), bucket);
  }

  return bucketDates.map((date) => buckets.get(date.getTime()) || { date, counts: new Map() });
}

function dailyGenreRecords(tracks, genresByArtist) {
  const sorted = sortTracksAscending(tracks);
  const first = startOfDay(trackDate(sorted[0]));
  const last = startOfDay(trackDate(sorted[sorted.length - 1]));
  const dayRange = [];
  let cursor = cloneDate(first);

  while (cursor.getTime() <= last.getTime()) {
    dayRange.push(cloneDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }

  const buckets = new Map(dayRange.map((date) => [date.getTime(), { date, counts: new Map() }]));

  for (const track of sorted) {
    const date = startOfDay(trackDate(track));
    const bucket = buckets.get(date.getTime()) || { date, counts: new Map() };
    const genre = genreForTrack(track, genresByArtist);
    bucket.counts.set(genre, (bucket.counts.get(genre) || 0) + 1);
    buckets.set(date.getTime(), bucket);
  }

  return dayRange.map((date) => buckets.get(date.getTime()) || { date, counts: new Map() });
}

function topGenresFromCounts(counts, topCount) {
  if (!(counts instanceof Map) || !counts.size) {
    return [];
  }

  return [...counts.entries()]
    .filter(([, count]) => Number(count) > 0)
    .sort((left, right) => right[1] - left[1] || compareLabels(left[0], right[0]))
    .slice(0, Math.max(1, topCount))
    .map(([genre]) => genre);
}

function buildDynamicTopGenreRows(records, topCount) {
  const keyTotals = new Map();
  const rows = records.map((record) => {
    const topGenres = topGenresFromCounts(record.counts, topCount);
    const selectedGenres = new Set(topGenres);
    const row = { date: record.date };
    let other = 0;

    for (const [genre, count] of record.counts.entries()) {
      if (selectedGenres.has(genre)) {
        row[genre] = count;
        keyTotals.set(genre, (keyTotals.get(genre) || 0) + count);
      } else {
        other += count;
      }
    }

    row.Other = other;
    return row;
  });

  return { keyTotals, rows };
}

function mergeTimelineGenreKeys(...totalsSets) {
  const merged = new Map();

  for (const totals of totalsSets) {
    for (const [genre, count] of totals.entries()) {
      merged.set(genre, (merged.get(genre) || 0) + count);
    }
  }

  return [
    ...[...merged.entries()]
      .sort((left, right) => right[1] - left[1] || compareLabels(left[0], right[0]))
      .map(([genre]) => genre),
    'Other',
  ];
}

function normalizeTimelineRows(rows, keys) {
  return rows.map((row) => {
    const normalized = { date: row.date };

    for (const key of keys) {
      normalized[key] = Number(row[key] || 0);
    }

    return normalized;
  });
}

function toPercentRows(rows, keys) {
  return rows.map((row) => {
    const total = keys.reduce((sum, key) => sum + Number(row[key] || 0), 0) || 1;
    const next = { date: row.date };
    for (const key of keys) {
      next[key] = (Number(row[key] || 0) / total) * 100;
    }
    return next;
  });
}

export function buildGenreTimeline(dataset, period = 'month', topCount = 10, startTimestamp = null, finishTimestamp = null) {
  const tracks = tracksInWindow(Array.isArray(dataset?.tracks) ? dataset.tracks : [], startTimestamp, finishTimestamp);
  if (!tracks.length) {
    return null;
  }

  const genresByArtist = dataset?.genresByArtist || {};
  const periodBuckets = genreBucketRecords(tracks, period, genresByArtist);
  const cumulativeTotals = new Map();
  const cumulativeRecords = periodBuckets.map((bucket) => {
    for (const [genre, count] of bucket.counts.entries()) {
      cumulativeTotals.set(genre, (cumulativeTotals.get(genre) || 0) + count);
    }

    return {
      counts: new Map(cumulativeTotals),
      date: bucket.date,
    };
  });

  const dailyBuckets = dailyGenreRecords(tracks, genresByArtist);
  const windowDays = ROLLING_WINDOWS[period] || 30;
  const rollingRecords = [];
  const rollingTotals = new Map();
  const queue = [];

  for (const bucket of dailyBuckets) {
    queue.push(bucket);
    for (const [genre, count] of bucket.counts.entries()) {
      rollingTotals.set(genre, (rollingTotals.get(genre) || 0) + count);
    }

    while (queue.length > windowDays) {
      const removed = queue.shift();
      for (const [genre, count] of removed.counts.entries()) {
        const nextValue = (rollingTotals.get(genre) || 0) - count;
        if (nextValue > 0) {
          rollingTotals.set(genre, nextValue);
        } else {
          rollingTotals.delete(genre);
        }
      }
    }

    rollingRecords.push({
      counts: new Map(rollingTotals),
      date: bucket.date,
    });
  }

  const cumulativeSeries = buildDynamicTopGenreRows(cumulativeRecords, topCount);
  const rollingSeries = buildDynamicTopGenreRows(rollingRecords, topCount);
  const keys = mergeTimelineGenreKeys(cumulativeSeries.keyTotals, rollingSeries.keyTotals);
  const cumulativeRows = normalizeTimelineRows(cumulativeSeries.rows, keys);
  const rollingRows = normalizeTimelineRows(rollingSeries.rows, keys);
  const colors = createGenrePalette(keys);
  colors.Other = '#999b89';

  return {
    colors,
    cumulativeCounts: cumulativeRows,
    cumulativePercentages: toPercentRows(cumulativeRows, keys),
    keys,
    period,
    rollingCounts: rollingRows,
    rollingPercentages: toPercentRows(rollingRows, keys),
    topGenres: keys.filter((key) => key !== 'Other'),
    windowDays,
  };
}

export function buildFirstAchievers(dataset, threshold = 100, finishTimestamp = null) {
  const tracks = sortTracksAscending(filterTracksToTimestamp(Array.isArray(dataset?.tracks) ? dataset.tracks : [], finishTimestamp));
  if (!tracks.length) {
    return [];
  }

  const counts = new Map();
  const achievedAt = new Map();

  for (const track of tracks) {
    const artistKey = normalizeKey(track.artist);
    const current = counts.get(artistKey);
    const nextCount = (current?.count || 0) + 1;
    counts.set(artistKey, {
      artist: track.artist,
      firstTimestamp: current?.firstTimestamp || track.timestamp,
      count: nextCount,
    });

    if (nextCount === threshold && !achievedAt.has(artistKey)) {
      achievedAt.set(artistKey, {
        achievedTimestamp: track.timestamp,
        artist: track.artist,
      });
    }
  }

  return [...achievedAt.values()]
    .map((entry) => {
      const artistStats = counts.get(normalizeKey(entry.artist));
      const firstTimestamp = artistStats?.firstTimestamp || null;
      const daysToThreshold =
        Number.isFinite(firstTimestamp) && Number.isFinite(entry.achievedTimestamp)
          ? Math.max(0, (entry.achievedTimestamp - firstTimestamp) / DAY_SECONDS)
          : null;

      return {
        achievedTimestamp: entry.achievedTimestamp,
        artist: entry.artist,
        currentTotal: artistStats?.count || threshold,
        daysToThreshold,
        firstTimestamp,
      };
    })
    .sort((left, right) => left.achievedTimestamp - right.achievedTimestamp || compareLabels(left.artist, right.artist))
    .map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
}

export function buildUniqued(dataset, mode = 'songs', topCount = 50, finishTimestamp = null) {
  const tracks = sortTracksAscending(filterTracksToTimestamp(Array.isArray(dataset?.tracks) ? dataset.tracks : [], finishTimestamp));
  if (!tracks.length) {
    return [];
  }

  const useAlbums = `${mode}`.toLowerCase() === 'albums';
  const itemCounts = new Map();

  for (const track of tracks) {
    const item = useAlbums ? normalizeText(track.album, 'Unknown Album') : normalizeText(track.track, 'Unknown Track');
    const key = entityKey([track.artist, item]);
    const current = itemCounts.get(key);
    if (current) {
      current.count += 1;
      current.lastTimestamp = track.timestamp;
    } else {
      itemCounts.set(key, {
        artist: track.artist,
        count: 1,
        firstTimestamp: track.timestamp,
        item,
        lastTimestamp: track.timestamp,
      });
    }
  }

  const topItems = [...itemCounts.values()]
    .sort((left, right) => right.count - left.count || compareLabels(left.artist, right.artist) || compareLabels(left.item, right.item))
    .slice(0, Math.max(1, topCount));

  const grouped = new Map();
  for (const [index, item] of topItems.entries()) {
    const artistKey = normalizeKey(item.artist);
    const current = grouped.get(artistKey);
    if (current) {
      current.count += 1;
      continue;
    }

    const daysToReachCurrentTotal = Number.isFinite(item.firstTimestamp) && Number.isFinite(item.lastTimestamp)
      ? Math.max(0, (item.lastTimestamp - item.firstTimestamp) / DAY_SECONDS)
      : null;

    grouped.set(artistKey, {
      artist: item.artist,
      count: 1,
      daysToReachCurrentTotal,
      rank: index + 1,
      scrobbles: item.count,
      topItem: item.item,
    });
  }

  return [...grouped.values()].sort((left, right) => left.rank - right.rank || compareLabels(left.artist, right.artist));
}

export function formatNumber(value) {
  return new Intl.NumberFormat().format(Number(value || 0));
}

export function formatDate(timestamp) {
  if (!timestamp) {
    return '-';
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
  }).format(timestamp * 1000);
}

export function formatRankMovement(delta) {
  if (!Number.isFinite(delta)) {
    return '0';
  }

  if (delta === 0) {
    return '0';
  }

  return delta > 0 ? `+${delta}` : `${delta}`;
}

export function labelTag(tag) {
  const safe = normalizeText(tag, 'untagged');
  if (!safe) {
    return 'Untagged';
  }

  return safe.charAt(0).toUpperCase() + safe.slice(1);
}

export function averageChange(rows) {
  if (!rows.length) {
    return 0;
  }

  return rows.reduce((total, row) => total + Number(row.rankDelta || 0), 0) / rows.length;
}

export function metricSeries(periodBuckets) {
  return [
    { color: '#c5432b', key: 'scrobbles', label: 'Scrobbles', values: periodBuckets.map((bucket) => ({ x: bucket.date, y: bucket.scrobbles })) },
    { color: '#717b56', key: 'uniqueArtists', label: 'Unique artists', values: periodBuckets.map((bucket) => ({ x: bucket.date, y: bucket.uniqueArtists })) },
    { color: '#b98c40', key: 'uniqueAlbums', label: 'Unique albums', values: periodBuckets.map((bucket) => ({ x: bucket.date, y: bucket.uniqueAlbums })) },
    { color: '#6b7f8f', key: 'uniqueTracks', label: 'Unique tracks', values: periodBuckets.map((bucket) => ({ x: bucket.date, y: bucket.uniqueTracks })) },
    { color: '#906679', key: 'uniqueGenres', label: 'Unique genres', values: periodBuckets.map((bucket) => ({ x: bucket.date, y: bucket.uniqueGenres })) },
  ];
}

export function periodLabel(period) {
  const labels = {
    day: 'Day',
    month: 'Month',
    quarter: 'Quarter',
    week: 'Week',
    year: 'Year',
  };

  return labels[period] || 'Day';
}
