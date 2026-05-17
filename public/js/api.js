async function readJson(response) {
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data?.error || 'Request failed.');
  }

  return data;
}

function buildScrobbleQuery(username, options = {}) {
  const params = new URLSearchParams({
    user: username,
  });

  const from = Number(options.from);
  if (Number.isFinite(from) && from > 0) {
    params.set('from', `${Math.floor(from)}`);
  }

  const to = Number(options.to);
  if (Number.isFinite(to) && to > 0) {
    params.set('to', `${Math.floor(to)}`);
  }

  return params;
}

export async function fetchHealth() {
  const response = await fetch('/api/health');
  return readJson(response);
}

export async function fetchScrobbleMeta(username, options = {}) {
  const response = await fetch(`/api/scrobbles/meta?${buildScrobbleQuery(username, options).toString()}`);
  return readJson(response);
}

export async function fetchScrobblePage(username, page, options = {}) {
  const params = buildScrobbleQuery(username, options);
  params.set('page', `${page}`);
  const response = await fetch(`/api/scrobbles/page?${params.toString()}`);
  return readJson(response);
}

export async function fetchArtistTags(artists) {
  const response = await fetch('/api/artist-tags', {
    body: JSON.stringify({ artists }),
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  });

  return readJson(response);
}
