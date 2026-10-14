const d3 = window.d3;
const TREEMAP_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const TREEMAP_CANVAS = '#f2efe7';
const TREEMAP_INNER_CANVAS = '#e8e5dc';
const TREEMAP_BORDER = '#a6a597';
const TREEMAP_LABEL = '#25251f';
const TREEMAP_LABEL_SOFT = '#78796a';
const TREEMAP_LABEL_DARK = '#25251f';
const GENRE_COLORS = ['#717b56', '#b98c40', '#6b7f8f', '#906679', '#b75c3b', '#c5432b'];

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function mixHex(startHex, endHex, amount) {
  const safeAmount = clamp(amount, 0, 1);
  const start = startHex.replace('#', '');
  const end = endHex.replace('#', '');
  const parts = [0, 1, 2].map((index) => {
    const from = Number.parseInt(start.slice(index * 2, index * 2 + 2), 16);
    const to = Number.parseInt(end.slice(index * 2, index * 2 + 2), 16);
    const mixed = Math.round(from + (to - from) * safeAmount);
    return mixed.toString(16).padStart(2, '0');
  });
  return `#${parts.join('')}`;
}

function truncate(text, maxLength) {
  if (`${text}`.length <= maxLength) {
    return `${text}`;
  }

  return `${text}`.slice(0, maxLength - 1).trimEnd() + '…';
}

function stringHash(value) {
  let hash = 0;
  const text = `${value || ''}`;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function approximateLineLimit(width, fontSize, padding = 12) {
  return Math.max(4, Math.floor((Math.max(width - padding, 0)) / Math.max(fontSize * 0.56, 1)));
}

function wrapLabel(text, maxCharsPerLine, maxLines = 2) {
  const safeText = `${text || ''}`.trim();
  if (!safeText) {
    return [''];
  }

  const words = safeText.split(/\s+/u).filter(Boolean);
  if (!words.length) {
    return [safeText];
  }

  const rawLines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }

    rawLines.push(current);
    current = word;
  }

  if (current) {
    rawLines.push(current);
  }

  if (rawLines.length <= maxLines) {
    return rawLines.map((line) => truncate(line, maxCharsPerLine));
  }

  const lines = rawLines.slice(0, maxLines - 1);
  lines.push(truncate(rawLines.slice(maxLines - 1).join(' '), maxCharsPerLine));
  return lines;
}

function ensureD3() {
  if (!d3?.hierarchy || !d3?.treemap || !d3?.scaleOrdinal || !d3?.select) {
    throw new Error('The D3 treemap library did not load, so the treemap cannot render.');
  }
}

function appendText(group, x, y, fill, fontSize, fontWeight, lines) {
  const text = group
    .append('text')
    .attr('x', x)
    .attr('y', y)
    .attr('fill', fill)
    .attr('font-size', fontSize)
    .attr('font-weight', fontWeight)
    .attr('font-family', TREEMAP_FONT);

  lines.forEach((line, index) => {
    text
      .append('tspan')
      .attr('x', x)
      .attr('dy', index === 0 ? 0 : fontSize * 1.15)
      .text(line);
  });

  return text;
}

function appendCenteredText(group, x, y, fill, fontSize, fontWeight, label) {
  return group
    .append('text')
    .attr('x', x)
    .attr('y', y)
    .attr('fill', fill)
    .attr('font-size', fontSize)
    .attr('font-weight', fontWeight)
    .attr('font-family', TREEMAP_FONT)
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'middle')
    .text(label);
}

function leafTooltip(node) {
  return [
    node.data.name,
    `${node.parent?.data?.name || 'Untagged'} genre`,
    `Period plays: ${node.data.periodCount}`,
    `Finish rank: ${node.data.finishRank}`,
    `Start rank: ${node.data.startRank || 'none'}`,
    `Finish plays: ${node.data.finishCount}`,
    `Start plays: ${node.data.startCount}`,
    `Rank change: ${node.data.rankDelta}`,
    node.data.isNew ? 'New by the finish date' : '',
  ].join('\n');
}

function heatDeltaValue(delta) {
  if (!Number.isFinite(delta)) {
    return 0;
  }

  return delta;
}

function averageGenreDelta(children) {
  if (!Array.isArray(children) || !children.length) {
    return 0;
  }

  return children.reduce((total, child) => total + heatDeltaValue(child.rankDelta), 0) / children.length;
}

function formatDeltaLabel(delta) {
  if (!Number.isFinite(delta) || delta === 0) {
    return '0';
  }

  return delta > 0 ? `+${delta}` : `${delta}`;
}

export function rankHeatColor(delta, isNew = false) {
  if (isNew) {
    return '#b5c0c7';
  }

  if (!Number.isFinite(delta) || delta === 0) {
    return '#dedbd0';
  }

  const amount = clamp(Math.abs(delta) / 30, 0, 1);
  return delta > 0 ? mixHex('#e6e8dd', '#b0b899', amount) : mixHex('#ebdfd7', '#cf9a86', amount);
}

export function genreColor(name) {
  const hash = stringHash(name);
  const color = GENRE_COLORS[hash % GENRE_COLORS.length];
  const paperMix = 0.5 + ((hash >>> 8) % 10) / 100;
  return mixHex(color, TREEMAP_CANVAS, paperMix);
}

function isRankMovementMode(mode) {
  return mode === 'movement' || mode === 'heat';
}

export function renderLegend(container, mode) {
  if (isRankMovementMode(mode)) {
    container.classList.remove('hidden');
    container.innerHTML = `
      <span class="legend-chip"><span class="legend-swatch" style="background:${rankHeatColor(-8)}"></span>Rank slipped from start to finish</span>
      <span class="legend-chip"><span class="legend-swatch" style="background:${rankHeatColor(0)}"></span>No rank change</span>
      <span class="legend-chip"><span class="legend-swatch" style="background:${rankHeatColor(8)}"></span>Rank improved from start to finish</span>
      <span class="legend-chip"><span class="legend-swatch" style="background:${rankHeatColor(1, true)}"></span>New after start date</span>
    `;
    return;
  }

  container.innerHTML = '';
  container.classList.add('hidden');
}

function hierarchyValue(node) {
  return node.children ? 0 : Number(node.value || 0);
}

function sortByValue(left, right) {
  return right.value - left.value || `${left.data.name}`.localeCompare(`${right.data.name}`);
}

function createTreemapLayout(width, height, paddingInner = 6) {
  return d3
    .treemap()
    .tile(d3.treemapSquarify.ratio(1))
    .size([width, height])
    .round(true)
    .paddingOuter(0)
    .paddingInner(paddingInner);
}

function renderGenreContents(group, node, dimensions) {
  const { fill, mode, onClick } = dimensions;
  const groupWidth = Math.max(dimensions.width, 0);
  const groupHeight = Math.max(dimensions.height, 0);
  const groupFill = isRankMovementMode(mode) ? rankHeatColor(averageGenreDelta(node.data.children || [])) : fill;
  const canShowGenreLabel = groupWidth > 32 && groupHeight > 18;
  const titleFontSize = clamp(Math.min(groupWidth * 0.09, groupHeight * 0.22), 8, 18);
  const titleLines = canShowGenreLabel
    ? wrapLabel(node.data.name, approximateLineLimit(groupWidth, titleFontSize, 16), groupHeight > 72 ? 2 : 1)
    : [];
  const titleBand = canShowGenreLabel
    ? Math.min(
        Math.max(titleFontSize * (titleLines.length * 1.18) + 10, 16),
        Math.max(groupHeight - 4, 16),
      )
    : 6;
  const groupPadding = groupWidth > 90 && groupHeight > 90 ? 8 : 5;
  const innerWidthForArtists = Math.max(groupWidth - groupPadding * 2, 0);
  const innerHeightForArtists = Math.max(groupHeight - titleBand - groupPadding * 2, 0);

  group
    .append('rect')
    .attr('width', groupWidth)
    .attr('height', groupHeight)
    .attr('fill', groupFill)
    .attr('stroke', TREEMAP_BORDER)
    .attr('stroke-width', 1.8);

  if (onClick) {
    group.style('cursor', 'zoom-in').on('click', (event) => {
      event.stopPropagation();
      onClick(node.data.name);
    });
  }

  if (canShowGenreLabel) {
    appendText(group, 10, titleFontSize + 5, TREEMAP_LABEL_DARK, titleFontSize.toFixed(1), 800, titleLines);
  }

  if (innerWidthForArtists <= 0 || innerHeightForArtists <= 0 || !node.data.children?.length) {
    return;
  }

  const artistRoot = d3
    .hierarchy({
      children: node.data.children,
      name: node.data.name,
    })
    .sum(hierarchyValue)
    .sort(sortByValue);

  createTreemapLayout(innerWidthForArtists, innerHeightForArtists, groupWidth > 160 && groupHeight > 120 ? 5 : 3)(artistRoot);

  const artistLayer = group
    .append('g')
    .attr('transform', `translate(${groupPadding}, ${titleBand + groupPadding})`)
    .selectAll('g.artist-node')
    .data(artistRoot.leaves())
    .join('g')
    .attr('class', 'artist-node')
    .attr('transform', (artistNode) => `translate(${artistNode.x0}, ${artistNode.y0})`);

  artistLayer
    .append('rect')
    .attr('width', (artistNode) => Math.max(artistNode.x1 - artistNode.x0, 0))
    .attr('height', (artistNode) => Math.max(artistNode.y1 - artistNode.y0, 0))
    .attr('fill', (artistNode) =>
      isRankMovementMode(mode)
        ? rankHeatColor(artistNode.data.rankDelta, artistNode.data.isNew)
        : mixHex(fill, TREEMAP_CANVAS, 0.12),
    )
    .attr('stroke', TREEMAP_BORDER)
    .attr('stroke-width', 1.15)
    .append('title')
    .text((artistNode) => leafTooltip(artistNode));

  if (onClick) {
    artistLayer.style('cursor', 'zoom-in');
  }

  artistLayer.each(function renderLeafLabels(artistNode) {
    const artistGroup = d3.select(this);
    const widthAvailable = artistNode.x1 - artistNode.x0;
    const heightAvailable = artistNode.y1 - artistNode.y0;
    const textPadding = clamp(Math.min(widthAvailable, heightAvailable) * 0.08, 1, 8);
    const rawNameFontSize = Math.min(
      Math.max(widthAvailable - textPadding * 2, 0) * 0.24,
      Math.max(heightAvailable - textPadding * 2, 0) * 0.78,
      16,
    );

    if (rawNameFontSize < 3) {
      return;
    }

    const nameFontSize = rawNameFontSize;
    const maxNameLines = heightAvailable >= nameFontSize * 2.35 && widthAvailable >= 40 ? 2 : 1;
    const nameLines = wrapLabel(
      artistNode.data.name,
      approximateLineLimit(widthAvailable, nameFontSize, textPadding * 2 + 2),
      maxNameLines,
    );
    const countFontSize = clamp(nameFontSize * 0.88, 5, 15);
    const showCount = nameFontSize >= 5 && heightAvailable > nameFontSize * (nameLines.length + 1.35);
    const showDelta = isRankMovementMode(mode) && nameFontSize >= 5 && widthAvailable > 60 && heightAvailable > nameFontSize * (nameLines.length + 2.35);

    appendText(
      artistGroup,
      textPadding,
      textPadding + nameFontSize,
      TREEMAP_LABEL_DARK,
      nameFontSize.toFixed(1),
      800,
      nameLines,
    );

    let nextY = textPadding + nameFontSize + (nameLines.length - 1) * nameFontSize * 1.15;
    if (showCount) {
      nextY += countFontSize * 1.25;
      appendText(
        artistGroup,
        textPadding,
        nextY,
        TREEMAP_LABEL_DARK,
        countFontSize.toFixed(1),
        700,
        [`${artistNode.data.periodCount}`],
      );
    }

    if (showDelta) {
      nextY += countFontSize * 1.05;
      appendText(
        artistGroup,
        textPadding,
        nextY,
        TREEMAP_LABEL_DARK,
        Math.max(countFontSize * 0.82, 4.5).toFixed(1),
        700,
        [`Delta ${formatDeltaLabel(artistNode.data.rankDelta)}`],
      );
    }
  });
}

function fullscreenAwareTreemapHeight(svg) {
  const fullscreenTarget = document.fullscreenElement || document.webkitFullscreenElement || null;
  if (!fullscreenTarget || !fullscreenTarget.contains(svg)) {
    return null;
  }

  const targetRect = fullscreenTarget.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  const availableHeight = Math.floor(targetRect.height - Math.max(0, svgRect.top - targetRect.top) - 28);
  return Math.max(620, availableHeight);
}

export function renderTreemap(svg, tree, mode, options = {}) {
  ensureD3();

  if (!tree?.children?.length) {
    svg.innerHTML = '';
    return;
  }

  const { focusGenre = '', onGenreSelect = null, onResetZoom = null } = options;
  const width = Math.max(svg.clientWidth || svg.parentElement?.clientWidth || 960, 320);
  const fullscreenHeight = fullscreenAwareTreemapHeight(svg);
  const height = Number.isFinite(fullscreenHeight) ? fullscreenHeight : Math.max(620, Math.round(width * 0.68));
  const outerPadding = 14;
  const innerWidth = width - outerPadding * 2;
  const innerHeight = height - outerPadding * 2;
  const genreRoot = d3.hierarchy(tree).sum(hierarchyValue).sort(sortByValue);
  createTreemapLayout(innerWidth, innerHeight, 6)(genreRoot);
  const genreNodes = genreRoot.children || [];
  const genreScale = d3
    .scaleOrdinal()
    .domain(genreNodes.map((node) => node.data.name))
    .range(genreNodes.map((node) => genreColor(node.data.name)));
  const focusedGenre =
    genreNodes.find((node) => `${node.data.name}`.toLowerCase() === `${focusGenre || ''}`.trim().toLowerCase()) || null;

  const root = d3.select(svg);
  root.selectAll('*').remove();
  root.attr('viewBox', `0 0 ${width} ${height}`).attr('preserveAspectRatio', 'xMidYMid meet');

  root
    .append('rect')
    .attr('width', width)
    .attr('height', height)
    .attr('fill', TREEMAP_CANVAS)
    .style('cursor', focusedGenre ? 'zoom-out' : 'default')
    .on('click', () => {
      if (focusedGenre && onResetZoom) {
        onResetZoom();
      }
    });

  const canvas = root.append('g').attr('transform', `translate(${outerPadding}, ${outerPadding})`);
  canvas
    .append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', TREEMAP_INNER_CANVAS)
    .attr('stroke', TREEMAP_BORDER)
    .attr('stroke-width', 1.4)
    .style('cursor', focusedGenre ? 'zoom-out' : 'default')
    .on('click', () => {
      if (focusedGenre && onResetZoom) {
        onResetZoom();
      }
    });

  appendText(canvas, 10, 20, TREEMAP_LABEL, 11, 700, [focusedGenre ? `${tree.name} / ${focusedGenre.data.name}` : tree.name]);

  if (focusedGenre) {
    const focusedGroup = canvas.append('g').attr('class', 'genre-focus');
    renderGenreContents(focusedGroup, focusedGenre, {
      fill: genreScale(focusedGenre.data.name),
      height: innerHeight,
      mode,
      onClick: null,
      width: innerWidth,
    });
    return;
  }

  const groups = canvas.append('g').selectAll('g.genre-node').data(genreNodes).join('g').attr('class', 'genre-node');

  groups.each(function renderGenre(node) {
    const group = d3.select(this);
    group.attr('transform', `translate(${node.x0}, ${node.y0})`);
    renderGenreContents(group, node, {
      fill: genreScale(node.data.name),
      height: Math.max(node.y1 - node.y0, 0),
      mode,
      onClick: onGenreSelect,
      width: Math.max(node.x1 - node.x0, 0),
    });
  });
}
