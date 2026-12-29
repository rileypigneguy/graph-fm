const SITE = 'https://www.last.fm';

function clean(value) {
  return `${value || ''}`.replace(/\s+/gu, ' ').trim();
}

/** Last.fm writes spaces as "+", so a real plus sign has to be escaped twice. */
function segment(value) {
  return encodeURIComponent(value).replaceAll('%2B', '%252B').replaceAll('%20', '+');
}

function catalogueUrl(...parts) {
  // Plays without a name are labelled "Unknown ..." here and have no page there.
  if (parts.some((part) => !part || /^unknown (artist|album|track)$/iu.test(part))) {
    return '';
  }
  return `${SITE}/music/${parts.map((part) => (part === '_' ? part : segment(part))).join('/')}`;
}

export function artistUrl(artist) {
  return catalogueUrl(clean(artist));
}

export function albumUrl(artist, album) {
  return catalogueUrl(clean(artist), clean(album));
}

export function trackUrl(artist, track) {
  return catalogueUrl(clean(artist), '_', clean(track));
}

export function userUrl(username) {
  return `${SITE}/user/${encodeURIComponent(clean(username))}`;
}
