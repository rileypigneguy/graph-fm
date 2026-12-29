import { SERIES_COLORS } from './analytics.js?v=20261230';

const d3 = window.d3;
const OTHER_COLOR = '#c9ced4';
const PALE_BANDS = ['#eff1f3', '#f5f6f7'];
const GREY_BANDS = ['#c6cbd2', '#d6dade'];
const DEMO_GENRES = ['shoegaze', 'hip-hop', 'jazz', 'techno', 'folk', 'pop', 'ambient', 'soul'];
const DEMO_POINTS = 64;
// Biggest band in the middle, the rest outward.
const BAND_ORDER = [3, 4, 2, 5, 1, 6, 0, 7];
const EMPTY_WEIGHT = 0.3;
const LABEL_LIMIT = 22;
const MIN_LABEL_SIZE = 11;
// Long enough to read a name before it can change.
const BAND_HOLD_MS = 700;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function labelInk(fill) {
  const { l } = d3.lab(fill);
  return l > 58 ? '#14161a' : '#ffffff';
}

function seededRandom(text) {
  let hash = 2166136261;
  for (const char of text) {
    hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  }
  return () => {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    return hash / 4294967296;
  };
}

function demoParams(seed) {
  const random = seededRandom(seed || 'graph fm');
  return DEMO_GENRES.map(() => [
    0.5 + random() * 0.9, // weight
    1.2 + random() * 2.6, // slow frequency
    random() * Math.PI * 2, // slow phase
    3 + random() * 5, // fast frequency
    random() * Math.PI * 2, // fast phase
  ]);
}

/**
 * The landing page wave. Every username bends it into a different shape. While
 * a history loads, the plays step draws it in grey from the left and the
 * genres step colours it in, with bands named after what has arrived so far.
 */
export function createSignal(container) {
  let shape = demoParams('');
  let params = shape;
  let stage = 'idle';
  let bandKind = 'idle';
  let bands = DEMO_GENRES.map((label, index) => ({ label, weight: shape[index][0] }));
  let pending = null;
  let changedAt = 0;
  let running = false;
  let frame = 0;
  let clock = 0;
  let lastTime = 0;
  let size = { height: 0, width: 0 };
  let progress = { colour: 1, grey: 1 };
  let labelEase = 1;
  let fadeStep = 1;
  const labels = DEMO_GENRES.map((text) => ({ alpha: 1, at: DEMO_POINTS / 2, text }));

  const svg = d3.select(container).append('svg');
  const clips = Object.fromEntries(
    ['grey', 'colour'].map((name) => [
      name,
      svg.append('clipPath').attr('id', `signal-${name}`).append('rect').attr('x', 0).attr('y', 0),
    ]),
  );
  const pale = svg.append('g');
  const grey = svg.append('g').attr('clip-path', 'url(#signal-grey)');
  const names = svg.append('g').attr('fill', '#14161a');
  const colour = svg.append('g').attr('clip-path', 'url(#signal-colour)');

  function draw() {
    const { height, width } = size;
    if (!height || !width) {
      return;
    }

    const rows = d3.range(DEMO_POINTS).map((index) => {
      const u = index / (DEMO_POINTS - 1);
      return params.map(([weight, slow, slowPhase, fast, fastPhase]) => {
        const swell = 1 + 0.75 * Math.sin(u * slow * Math.PI + slowPhase + clock * 0.22);
        const ripple = 1 + 0.3 * Math.sin(u * fast * Math.PI + fastPhase - clock * 0.35);
        return weight * swell * ripple;
      });
    });
    const series = d3.stack().keys(d3.range(DEMO_GENRES.length)).offset(d3.stackOffsetSilhouette)(rows);
    const reach = d3.max(series, (band) => d3.max(band, (point) => point[1])) || 1;
    const x = d3.scaleLinear([0, DEMO_POINTS - 1], [-2, width + 2]);
    const y = d3.scaleLinear([-reach, reach], [height, 0]);
    const area = d3.area((_, index) => x(index), (point) => y(point[0]), (point) => y(point[1])).curve(d3.curveBasis);

    for (const [layer, fill] of [
      [pale, (_, index) => PALE_BANDS[index % 2]],
      [grey, (_, index) => GREY_BANDS[index % 2]],
      [colour, (_, index) => SERIES_COLORS[index]],
    ]) {
      layer.selectAll('path').data(series).join('path').attr('fill', fill).attr('d', area);
    }

    const fontSize = width < 600 ? 15 : 22;
    const placed = series.map((band, index) => {
      const label = labels[index];
      const wanted = bands[index]?.label || '';
      if (label.text !== wanted) {
        // Fade the old name out before the new one fades in.
        label.alpha = Math.max(0, label.alpha - fadeStep);
        if (!label.alpha) {
          label.text = wanted;
          label.fresh = true;
        }
      } else {
        label.alpha = Math.min(1, label.alpha + fadeStep);
      }

      // Drift each name toward the spot where its band has the most clear height for it.
      const half = Math.min((label.text.length * fontSize * 0.56) / 2, width / 2 - 12);
      const reachPoints = Math.ceil((half / width) * DEMO_POINTS);
      const inset = Math.min(reachPoints + 2, DEMO_POINTS / 2 - 1);
      const fit = (centre) => {
        const under = band.slice(Math.max(0, centre - reachPoints), centre + reachPoints + 1);
        const top = d3.max(under, (point) => y(point[1]));
        const bottom = d3.min(under, (point) => y(point[0]));
        return { middle: (top + bottom) / 2, room: bottom - top };
      };
      const best = d3.greatest(d3.range(inset, DEMO_POINTS - inset), (centre) => fit(centre).room);
      // A new name starts where it fits; after that it follows the band.
      label.at += (best - label.at) * (label.fresh ? 1 : labelEase);
      label.fresh = false;
      const at = Math.max(inset, Math.min(label.at, DEMO_POINTS - 1 - inset));
      // Blend the two nearest points so the name glides instead of stepping.
      const from = fit(Math.floor(at));
      const to = fit(Math.ceil(at));
      const blend = at % 1;
      const room = from.room + (to.room - from.room) * blend;
      return {
        fill: labelInk(SERIES_COLORS[index]),
        opacity: label.alpha * Math.max(0, Math.min(1, (room - MIN_LABEL_SIZE) / 6)),
        // Shrink to fit a thin band before giving up on the name.
        size: Math.max(MIN_LABEL_SIZE, Math.min(fontSize, room * 0.85)),
        text: label.text,
        x: x(at),
        y: from.middle + (to.middle - from.middle) * blend,
      };
    });

    for (const layer of [names, colour]) {
      layer
        .selectAll('text')
        .data(placed)
        .join('text')
        .attr('x', (label) => label.x)
        .attr('y', (label) => label.y)
        .attr('dy', '0.32em')
        .attr('text-anchor', 'middle')
        .attr('font-size', (label) => label.size)
        .attr('opacity', (label) => label.opacity)
        .text((label) => label.text);
    }
    colour.selectAll('text').attr('fill', (label) => label.fill);
  }

  function syncClips() {
    for (const [name, rect] of Object.entries(clips)) {
      rect.attr('height', size.height).attr('width', size.width * progress[name]);
    }
  }

  function measure() {
    size = { height: container.clientHeight, width: container.clientWidth };
    svg.attr('viewBox', `0 0 ${size.width} ${size.height}`);
    syncClips();
    draw();
  }

  function targetParams() {
    return shape.map(([, ...rest], index) => [bands[index]?.weight ?? EMPTY_WEIGHT, ...rest]);
  }

  /** Without animation there are no frames to ease over, so jump to the end state. */
  function settle() {
    if (reducedMotion.matches) {
      params = targetParams();
      labelEase = 1;
      fadeStep = 1;
      draw();
      draw();
    }
  }

  function applyPending() {
    if (!pending) {
      return;
    }
    const { items, kind } = pending;
    pending = null;
    changedAt = window.performance.now();

    // A name stays in its band for as long as it stays in the top eight.
    const next = kind === bandKind ? [...bands] : DEMO_GENRES.map(() => null);
    const byLabel = new Map(items.map((item) => [item.label, item]));
    for (const [index, band] of next.entries()) {
      next[index] = band && byLabel.has(band.key) ? { ...band, weight: byLabel.get(band.key).weight } : null;
      if (next[index]) {
        byLabel.delete(band.key);
      }
    }
    const free = BAND_ORDER.filter((index) => !next[index]);
    for (const item of byLabel.values()) {
      const label = item.label.length > LABEL_LIMIT ? `${item.label.slice(0, LABEL_LIMIT - 1).trimEnd()}…` : item.label;
      next[free.shift()] = { key: item.label, label, weight: item.weight };
    }
    bands = next;
    bandKind = kind;
    settle();
  }

  function resetBands() {
    pending = null;
    bandKind = 'idle';
    bands = DEMO_GENRES.map((label, index) => ({ label, weight: shape[index][0] }));
    settle();
  }

  function tick(now) {
    const delta = Math.max(0, Math.min((now - lastTime) / 1000, 0.1));
    lastTime = now;
    clock += delta;
    if (pending && now - changedAt > BAND_HOLD_MS) {
      applyPending();
    }
    const target = targetParams();
    const ease = 1 - Math.exp(-delta * 5);
    params = params.map((band, i) => band.map((value, j) => value + (target[i][j] - value) * ease));
    labelEase = 1 - Math.exp(-delta * 1.5);
    fadeStep = delta * 5;
    draw();
    frame = window.requestAnimationFrame(tick);
  }

  new ResizeObserver(measure).observe(container);

  return {
    /** The colour each of the listener's genres ended up with. */
    genreColors() {
      applyPending();
      return bandKind === 'genres'
        ? Object.fromEntries(bands.flatMap((band, index) => (band ? [[band.key, SERIES_COLORS[index]]] : [])))
        : {};
    },
    /** Names the bands after `items` ({ label, weight }), keeping the eight heaviest. */
    setBands(kind, items) {
      const top = [...items].sort((left, right) => right.weight - left.weight).slice(0, DEMO_GENRES.length);
      const heaviest = top[0]?.weight || 1;
      pending = { items: top.map(({ label, weight }) => ({ label, weight: 0.45 + 1.1 * Math.sqrt(weight / heaviest) })), kind };
      if (kind !== bandKind || !running || reducedMotion.matches) {
        applyPending();
      }
    },
    setRunning(next) {
      if (next === running) {
        return;
      }
      running = next;
      window.cancelAnimationFrame(frame);
      if (running && !reducedMotion.matches) {
        lastTime = window.performance.now();
        frame = window.requestAnimationFrame(tick);
      }
    },
    /** 'plays' draws the wave, 'genres' colours it in, 'idle' shows the example. */
    setStage(next, ratio = 1) {
      if (next === 'plays' && stage === 'idle') {
        // Nothing is known yet, so drop the example names.
        bands = DEMO_GENRES.map((_, index) => ({ key: '', label: '', weight: shape[index][0] }));
        settle();
      } else if (next === 'idle' && stage !== 'idle') {
        resetBands();
      }
      stage = next;
      progress = { colour: next === 'idle' ? 1 : next === 'genres' ? ratio : 0, grey: next === 'plays' ? ratio : 1 };
      syncClips();
    },
    tune(username) {
      shape = demoParams(username.trim().toLowerCase());
      if (stage === 'idle') {
        resetBands();
      }
    },
  };
}

function foldGenres(timeline, limit, maxPoints) {
  const totals = timeline.keys
    .filter((key) => key !== 'Other')
    .map((key) => ({ key, total: d3.sum(timeline.rollingCounts, (row) => row[key] || 0) }))
    .sort((left, right) => right.total - left.total);
  const keys = totals.slice(0, limit).map((item) => item.key);
  // One point every few pixels keeps the outline smooth.
  const step = Math.max(1, Math.floor(timeline.rollingCounts.length / maxPoints));
  const last = timeline.rollingCounts.length - 1;
  const rows = timeline.rollingCounts.filter((_, index) => (last - index) % step === 0).map((row) => {
    const all = d3.sum(timeline.keys, (key) => row[key] || 0);
    const kept = Object.fromEntries(keys.map((key) => [key, row[key] || 0]));
    return { ...kept, Other: all - d3.sum(Object.values(kept)), date: row.date };
  });
  return { keys, rows };
}

/** Draws the listener's own genres. Returns the genre colours it used. */
export function renderGenreStream(container, timeline, formatNumber, previousColors = {}) {
  container.innerHTML = '';
  if (!timeline || timeline.rollingCounts.length < 3) {
    container.hidden = true;
    return {};
  }

  container.hidden = false;
  const width = container.clientWidth;
  const { keys, rows } = foldGenres(timeline, SERIES_COLORS.length, Math.max(30, width / 14));
  // A genre keeps its colour when the time range changes; newcomers take what is free.
  const kept = keys.map((key) => previousColors[key]).filter(Boolean);
  const free = SERIES_COLORS.filter((color) => !kept.includes(color));
  const colors = Object.fromEntries(keys.map((key) => [key, previousColors[key] || free.shift()]));
  const height = container.clientHeight;
  const axisHeight = 28;

  const svg = d3
    .select(container)
    .append('svg')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('role', 'img')
    .attr('aria-label', `Plays by genre over time. Biggest first: ${keys.join(', ')}.`);
  const series = d3.stack().keys([...keys, 'Other']).order(d3.stackOrderInsideOut).offset(d3.stackOffsetSilhouette)(rows);
  const reach = d3.max(series, (band) => d3.max(band, (point) => point[1])) || 1;
  const x = d3.scaleTime(d3.extent(rows, (row) => row.date), [0, width]);
  const y = d3.scaleLinear([-reach, reach], [height - axisHeight, 0]);
  const area = d3
    .area((point) => x(point.data.date), (point) => y(point[0]), (point) => y(point[1]))
    .curve(d3.curveMonotoneX);

  svg
    .append('g')
    .selectAll('path')
    .data(series)
    .join('path')
    .attr('fill', (band) => colors[band.key] || OTHER_COLOR)
    .attr('d', area);

  const label = svg.append('g').attr('class', 'stream-labels');
  for (const band of series) {
    // Put each name where its band is thickest, sized to fit, or leave it to the tooltip.
    let best = null;
    band.forEach((point, index) => {
      const px = x(point.data.date);
      const reachPoints = Math.ceil((band.key.length * 16) / (width / band.length) / 2);
      const under = band.slice(Math.max(0, index - reachPoints), index + reachPoints + 1);
      const top = d3.max(under, (item) => y(item[1]));
      const bottom = d3.min(under, (item) => y(item[0]));
      const fontSize = Math.min(34, (bottom - top) * 0.62);
      const half = (band.key.length * fontSize * 0.56) / 2;
      if (px - half > 20 && px + half < width - 20 && (!best || fontSize > best.fontSize)) {
        best = { fontSize, x: px, y: (top + bottom) / 2 };
      }
    });
    if (best && best.fontSize >= 12) {
      label
        .append('text')
        .attr('x', best.x)
        .attr('y', best.y)
        .attr('dy', '0.32em')
        .attr('text-anchor', 'middle')
        .attr('font-size', best.fontSize)
        .attr('fill', labelInk(colors[band.key] || OTHER_COLOR))
        .text(band.key);
    }
  }

  svg
    .append('g')
    .attr('class', 'stream-axis')
    .attr('transform', `translate(0, ${height - axisHeight})`)
    .call(d3.axisBottom(x).ticks(Math.max(3, Math.round(width / 160))).tickSize(6))
    .call((axis) => axis.select('.domain').remove())
    .call((axis) => axis.selectAll('.tick').filter((date) => x(date) < 34 || x(date) > width - 34).remove());

  const guide = svg.append('line').attr('class', 'stream-guide').attr('y1', 0).attr('y2', height - axisHeight).attr('opacity', 0);
  const tip = d3.select(container).append('div').attr('class', 'stream-tip').attr('hidden', true);
  const monthFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  svg
    .on('pointermove', (event) => {
      const [px] = d3.pointer(event);
      const row = rows[d3.bisector((item) => item.date).center(rows, x.invert(px))];
      const lines = [...keys, 'Other']
        .filter((key) => row[key] > 0)
        .sort((left, right) => row[right] - row[left])
        .slice(0, 6);
      guide.attr('x1', x(row.date)).attr('x2', x(row.date)).attr('opacity', 1);
      tip.attr('hidden', null).html('');
      tip.append('strong').text(monthFormat.format(row.date));
      for (const key of lines) {
        const line = tip.append('span');
        line.append('i').style('background', colors[key] || OTHER_COLOR);
        line.append('b').text(key);
        line.append('em').text(formatNumber(row[key]));
      }
      const tipWidth = tip.node().offsetWidth;
      const at = x(row.date);
      tip.style('left', `${at + tipWidth + 24 > width ? at - tipWidth - 12 : at + 12}px`);
    })
    .on('pointerleave', () => {
      guide.attr('opacity', 0);
      tip.attr('hidden', true);
    });

  return colors;
}
