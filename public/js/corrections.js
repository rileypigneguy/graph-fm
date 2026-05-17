const ARTIST_CORRECTIONS = {
  'Charli XCX': 'Charli xcx',
  'Travi$ Scott': 'Travis Scott',
  'geordie greep': 'Geordie Greep',
  Underscores: 'underscores',
  Nxworries: 'NxWorries',
  Boygenius: 'boygenius',
  Makaveli: '2Pac',
  'DeVon Hendryx': 'Devon Hendryx',
};

const GENRE_CORRECTIONS = {
  rap: 'Hip-hop',
  'hip hop': 'Hip-hop',
  hiphop: 'Hip-hop',
  'hip-hop': 'Hip-hop',
  rnb: 'R&B',
  'r&b': 'R&B',
  'rhythm and blues': 'R&B',
  'bubblegum bass': 'Hyperpop',
  'experimental hip hop': 'Experimental Hip-hop',
};

const GENRE_PREDETERMINED = {
  Quadeca: 'Alternative',
  'Ghetto Sage': 'Hip-hop',
  ssgkobe: 'Hip-hop',
  Common: 'Old School Hip-hop',
  'Wu-Tang Clan': 'Old School Hip-hop',
  'Mos Def': 'Old School Hip-hop',
  '2Pac': 'Old School Hip-hop',
  'Dr. Dre': 'Old School Hip-hop',
  'MF DOOM': 'Old School Hip-hop',
  Nas: 'Old School Hip-hop',
  OutKast: 'Old School Hip-hop',
  'The Roots': 'Old School Hip-hop',
  'The Pharcyde': 'Old School Hip-hop',
  GZA: 'Old School Hip-hop',
  RZA: 'Old School Hip-hop',
  DMX: 'Old School Hip-hop',
  'Bone Thugs-N-Harmony': 'Old School Hip-hop',
  'A Tribe Called Quest': 'Old School Hip-hop',
  'Salt-N-Pepa': 'Old School Hip-hop',
  'Digable Planets': 'Old School Hip-hop',
  'Black Star': 'Old School Hip-hop',
  'Snoop Dogg': 'Old School Hip-hop',
  Fugees: 'Old School Hip-hop',
  'De La Soul': 'Old School Hip-hop',
  'Slum Village': 'Old School Hip-hop',
  Eminem: 'Old School Hip-hop',
  'Black Sheep': 'Old School Hip-hop',
  'Mobb Deep': 'Old School Hip-hop',
  'The Notorious B.I.G.': 'Old School Hip-hop',
  'Run-D.M.C.': 'Old School Hip-hop',
  'JAY-Z': 'Old School Hip-hop',
  'Ice Cube': 'Old School Hip-hop',
  'Eric B. & Rakim': 'Old School Hip-hop',
  'Eazy-E': 'Old School Hip-hop',
  'Smif-N-Wessun': 'Old School Hip-hop',
  'Gang Starr': 'Old School Hip-hop',
  'Souls of Mischief': 'Old School Hip-hop',
  AZ: 'Old School Hip-hop',
  'Lost Boyz': 'Old School Hip-hop',
  'Da Brat': 'Old School Hip-hop',
  "Ol' Dirty Bastard": 'Old School Hip-hop',
  'Ghostface Killah': 'Old School Hip-hop',
  'Missy Elliott': 'Old School Hip-hop',
  'J Dilla': 'Beats',
  JPEGMAFIA: 'Experimental Hip-hop',
  'Death Grips': 'Experimental Hip-hop',
  'Danny Brown': 'Experimental Hip-hop',
  Deathgrips: 'Experimental Hip-hop',
  'clipping.': 'Experimental Hip-hop',
  $NOT: 'Trap',
  Cochise: 'Trap',
  'Young Stoner Life': 'Trap',
  Gunna: 'Trap',
  Quavo: 'Trap',
  'Travis Scott': 'Trap',
  Future: 'Trap',
  'Young Thug': 'Trap',
  XXXTENTACION: 'Emo rap',
  'Juice WRLD': 'Emo rap',
  'Terrace Martin': 'Jazz',
  Nujabes: 'Jazz',
  Blu: 'Jazz rap',
  'Blu & Exile': 'Jazz rap',
};

function normalizeLookupKey(value) {
  return `${value || ''}`.trim().toLowerCase();
}

const artistCorrectionsByKey = new Map(
  Object.entries(ARTIST_CORRECTIONS).map(([artist, correctedArtist]) => [normalizeLookupKey(artist), correctedArtist]),
);

const genreCorrectionsByKey = new Map(
  Object.entries(GENRE_CORRECTIONS).map(([genre, correctedGenre]) => [normalizeLookupKey(genre), correctedGenre]),
);

function normalizeText(value) {
  return `${value || ''}`.replace(/\s+/gu, ' ').trim();
}

export function applyArtistCorrection(artistName) {
  const normalizedArtist = normalizeText(artistName);
  if (!normalizedArtist) {
    return '';
  }

  return artistCorrectionsByKey.get(normalizeLookupKey(normalizedArtist)) || normalizedArtist;
}

export function applyGenreCorrection(genreName) {
  const normalizedGenre = normalizeText(genreName);
  if (!normalizedGenre) {
    return 'untagged';
  }

  return genreCorrectionsByKey.get(normalizeLookupKey(normalizedGenre)) || normalizedGenre;
}

const predeterminedGenresByArtistKey = new Map(
  Object.entries(GENRE_PREDETERMINED).map(([artist, genre]) => [
    normalizeLookupKey(applyArtistCorrection(artist)),
    applyGenreCorrection(genre),
  ]),
);

export function predeterminedGenreForArtist(artistName) {
  const artist = applyArtistCorrection(artistName);
  if (!artist) {
    return '';
  }

  return predeterminedGenresByArtistKey.get(normalizeLookupKey(artist)) || '';
}

function normalizeTagList(tags, fallbackGenre) {
  const normalizedTags = Array.isArray(tags)
    ? tags
        .map((tag) => {
          const name = applyGenreCorrection(tag?.name || '');
          if (!name || name === 'untagged') {
            return null;
          }

          return {
            ...tag,
            name,
          };
        })
        .filter(Boolean)
    : [];

  if (!fallbackGenre || fallbackGenre === 'untagged') {
    return normalizedTags;
  }

  const fallbackKey = normalizeLookupKey(fallbackGenre);
  if (normalizedTags.some((tag) => normalizeLookupKey(tag.name) === fallbackKey)) {
    return normalizedTags;
  }

  return normalizedTags.length
    ? [...normalizedTags, { count: 1, name: fallbackGenre }]
    : [{ count: 1, name: fallbackGenre }];
}

export function normalizeTrackRecord(track) {
  return {
    ...track,
    artist: applyArtistCorrection(track?.artist),
  };
}

export function normalizeTracks(tracks) {
  return (tracks || []).map(normalizeTrackRecord);
}

export function normalizeGenreRecord(record, fallbackArtist = '') {
  const artist = applyArtistCorrection(record?.artist || fallbackArtist);
  const predeterminedGenre = predeterminedGenreForArtist(artist);
  const genre = predeterminedGenre || applyGenreCorrection(record?.genre || record?.primaryTag || 'untagged');

  return {
    artist,
    fetchedAt: record?.fetchedAt || Date.now(),
    genre,
    tags: normalizeTagList(record?.tags, genre),
  };
}

export function normalizeGenresByArtist(recordsByArtist, fallbackArtists = []) {
  const normalizedRecords = {};

  for (const [artistKey, record] of Object.entries(recordsByArtist || {})) {
    const normalizedRecord = normalizeGenreRecord(record, artistKey);
    const normalizedArtistKey = normalizeLookupKey(normalizedRecord.artist || artistKey);
    if (!normalizedArtistKey) {
      continue;
    }

    normalizedRecords[normalizedArtistKey] = normalizedRecord;
  }

  for (const artist of fallbackArtists || []) {
    const correctedArtist = applyArtistCorrection(artist);
    const normalizedArtistKey = normalizeLookupKey(correctedArtist);
    if (!normalizedArtistKey || normalizedRecords[normalizedArtistKey]) {
      continue;
    }

    const predeterminedGenre = predeterminedGenreForArtist(correctedArtist);
    if (!predeterminedGenre) {
      continue;
    }

    normalizedRecords[normalizedArtistKey] = normalizeGenreRecord({
      artist: correctedArtist,
      genre: predeterminedGenre,
      tags: [{ count: 1, name: predeterminedGenre }],
    });
  }

  return normalizedRecords;
}

export function normalizeDataset(dataset) {
  if (!dataset) {
    return null;
  }

  const normalizedTracks = normalizeTracks(dataset?.tracks || []);
  const trackArtists = Array.from(
    new Set(normalizedTracks.map((track) => applyArtistCorrection(track.artist)).filter(Boolean)),
  );

  return {
    ...dataset,
    genresByArtist: normalizeGenresByArtist(dataset?.genresByArtist || dataset?.artistTags, trackArtists),
    tracks: normalizedTracks,
  };
}
