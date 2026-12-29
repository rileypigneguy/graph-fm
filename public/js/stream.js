import { SERIES_COLORS } from './analytics.js?v=20261229';

const d3 = window.d3;
const OTHER_COLOR = '#c9ced4';
const GREY_BANDS = ['#e3e6ea', '#eceef1'];
const DEMO_GENRES = ['shoegaze', 'hip-hop', 'jazz', 'techno', 'folk', 'pop', 'ambient', 'soul'];
const DEMO_POINTS = 64;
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
 * The landing page wave. Every username bends it into a different shape, and
 * while a history downloads the colour fills in from the left as real progress.
 */
export function createSignal(container) {
  let params = demoParams('');
  let target = params;
  let running = false;
  let frame = 0;
  let clock = 0;
  let lastTime = 0;
  let size = { height: 0, width: 0 };

  const svg = d3.select(container).append('svg');
  const clip = svg.append('clipPath').attr('id', 'signal-clip').append('rect').attr('y', 0).attr('x', 0);
  const grey = svg.append('g');
  const colour = svg.append('g').attr('clip-path', 'url(#signal-clip)');
  let progress = 1;
  let labelEase = 1;
  const labelAt = DEMO_GENRES.map(() => 0);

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

    grey.selectAll('path').data(series).join('path').attr('fill', (_, index) => GREY_BANDS[index % 2]).attr('d', area);
    colour.selectAll('path').data(series).join('path').attr('fill', (_, index) => SERIES_COLORS[index]).attr('d', area);

    const labels = series.map((band, index) => {
      // Drift each name toward the thickest part of its band.
      const inset = Math.ceil((70 / width) * DEMO_POINTS);
      const thickest = d3.maxIndex(band, (point, i) => (i < inset || i > DEMO_POINTS - 1 - inset ? 0 : point[1] - point[0]));
      labelAt[index] += (thickest - labelAt[index]) * labelEase;
      const at = Math.round(labelAt[index]);
      const top = y(band[at][1]);
      const bottom = y(band[at][0]);
      return { index, room: bottom - top, x: x(labelAt[index]), y: (top + bottom) / 2 };
    });
    const fontSize = width < 600 ? 15 : 22;
    colour
      .selectAll('text')
      .data(labels)
      .join('text')
      .attr('x', (label) => label.x)
      .attr('y', (label) => label.y)
      .attr('dy', '0.32em')
      .attr('text-anchor', 'middle')
      .attr('font-size', fontSize)
      .attr('fill', (label) => labelInk(SERIES_COLORS[label.index]))
      .attr('opacity', (label) => Math.max(0, Math.min(1, (label.room - fontSize * 1.5) / 10)))
      .text((label) => DEMO_GENRES[label.index]);
  }

  function measure() {
    size = { height: container.clientHeight, width: container.clientWidth };
    svg.attr('viewBox', `0 0 ${size.width} ${size.height}`);
    clip.attr('height', size.height).attr('width', size.width * progress);
    draw();
  }

  function tick(now) {
    const delta = Math.max(0, Math.min((now - lastTime) / 1000, 0.1));
    lastTime = now;
    clock += delta;
    const ease = 1 - Math.exp(-delta * 5);
    params = params.map((band, i) => band.map((value, j) => value + (target[i][j] - value) * ease));
    labelEase = 1 - Math.exp(-delta * 1.5);
    draw();
    frame = window.requestAnimationFrame(tick);
  }

  new ResizeObserver(measure).observe(container);

  return {
    setProgress(ratio) {
      progress = ratio;
      clip.attr('width', size.width * ratio);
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
    tune(username) {
      target = demoParams(username.trim().toLowerCase());
      if (reducedMotion.matches) {
        params = target;
        draw();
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
