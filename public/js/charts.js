const d3 = window.d3;
const CHART_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const CHART_SURFACE = '#f2efe7';
const CHART_STROKE = 'rgba(37, 37, 31, 0.28)';
const CHART_GRID = 'rgba(37, 37, 31, 0.12)';
const CHART_TEXT = '#25251f';
const CHART_TEXT_SOFT = '#78796a';
const CHART_FALLBACK = '#c5432b';
const CHART_TOOLTIP_BG = '#f2efe7';
const CHART_TOOLTIP_BORDER = '#25251f';
const CHART_GUIDE = 'rgba(197, 67, 43, 0.5)';
const HOVER_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function ensureD3() {
  if (!d3?.select || !d3?.scaleTime || !d3?.axisBottom || !d3?.line || !d3?.stack) {
    throw new Error('D3 did not load, so charts cannot render.');
  }
}

function numberFormatter(value) {
  return new Intl.NumberFormat().format(Number(value || 0));
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function formatHoverDate(value) {
  return HOVER_DATE_FORMATTER.format(value);
}

function nearestValue(sortedValues, targetValue) {
  if (!sortedValues.length) {
    return null;
  }

  if (sortedValues.length === 1) {
    return sortedValues[0];
  }

  const index = d3.bisectLeft(sortedValues, targetValue);
  if (index <= 0) {
    return sortedValues[0];
  }

  if (index >= sortedValues.length) {
    return sortedValues[sortedValues.length - 1];
  }

  const previous = sortedValues[index - 1];
  const next = sortedValues[index];
  return Math.abs(targetValue - previous) <= Math.abs(next - targetValue) ? previous : next;
}

function itemSelectionKey(item) {
  return `${item?.key ?? item?.label ?? ''}`;
}

function selectedKeySet(selectedKeys) {
  return new Set((selectedKeys || []).map((key) => `${key}`));
}

function filterSelectedItems(items, selectedKeys) {
  const activeKeys = selectedKeySet(selectedKeys);
  if (!activeKeys.size) {
    return items;
  }

  return items.filter((item) => activeKeys.has(itemSelectionKey(item)));
}

function filterSelectedKeys(keys, selectedKeys) {
  const activeKeys = selectedKeySet(selectedKeys);
  if (!activeKeys.size) {
    return keys;
  }

  return keys.filter((key) => activeKeys.has(`${key}`));
}

function drawTooltip(tooltip, options) {
  const { innerHeight, innerWidth, items, pointerX, pointerY, title } = options;
  const paddingX = 10;
  const paddingY = 8;
  const rowHeight = 18;

  tooltip.selectAll('*').remove();

  const content = tooltip.append('g');
  content
    .append('text')
    .attr('x', 0)
    .attr('y', 0)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('font-weight', 700)
    .attr('dominant-baseline', 'hanging')
    .text(title);

  items.forEach((item, index) => {
    const row = content.append('g').attr('transform', `translate(0, ${20 + index * rowHeight})`);
    row
      .append('circle')
      .attr('cx', 4)
      .attr('cy', 7)
      .attr('r', 4)
      .attr('fill', item.color);

    row
      .append('text')
      .attr('x', 14)
      .attr('y', 0)
      .attr('fill', CHART_TEXT)
      .attr('font-family', CHART_FONT)
      .attr('font-size', 11)
      .attr('dominant-baseline', 'hanging')
      .text(item.text);
  });

  const bounds = content.node().getBBox();
  content
    .insert('rect', ':first-child')
    .attr('x', bounds.x - paddingX)
    .attr('y', bounds.y - paddingY)
    .attr('width', bounds.width + paddingX * 2)
    .attr('height', bounds.height + paddingY * 2)
    .attr('rx', 0)
    .attr('fill', CHART_TOOLTIP_BG)
    .attr('stroke', CHART_TOOLTIP_BORDER);

  const tooltipWidth = bounds.width + paddingX * 2;
  const tooltipHeight = bounds.height + paddingY * 2;
  const left =
    pointerX + 14 + tooltipWidth <= innerWidth - 8
      ? pointerX + 14
      : Math.max(8, pointerX - tooltipWidth - 14);
  const top = clamp(pointerY + 14, 8, innerHeight - tooltipHeight - 8);
  tooltip.attr('transform', `translate(${left}, ${top})`);
}

function attachLineHover(chart, options) {
  const { formatter, innerHeight, innerWidth, series, x, y } = options;
  const dateValues = [...new Set(series.flatMap((item) => (item.values || []).map((point) => point.x.getTime())))].sort((left, right) => left - right);
  if (!dateValues.length) {
    return;
  }

  const preparedSeries = series.map((item) => ({
    ...item,
    valuesByTime: new Map((item.values || []).map((point) => [point.x.getTime(), point])),
  }));

  const hoverLayer = chart.append('g').attr('pointer-events', 'none').style('display', 'none');
  const guide = hoverLayer
    .append('line')
    .attr('y1', 0)
    .attr('y2', innerHeight)
    .attr('stroke', CHART_GUIDE)
    .attr('stroke-dasharray', '4 6');
  const markers = hoverLayer.append('g');
  const tooltip = hoverLayer.append('g');

  chart
    .append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .style('cursor', 'crosshair')
    .on('mouseenter', () => {
      hoverLayer.style('display', null);
    })
    .on('mouseleave', () => {
      hoverLayer.style('display', 'none');
    })
    .on('mousemove', (event) => {
      const [pointerX, pointerY] = d3.pointer(event);
      const hoveredValue = nearestValue(dateValues, x.invert(pointerX).getTime());
      if (!Number.isFinite(hoveredValue)) {
        hoverLayer.style('display', 'none');
        return;
      }

      const hoveredDate = new Date(hoveredValue);
      const markerRows = preparedSeries
        .map((item) => {
          const point = item.valuesByTime.get(hoveredValue);
          if (!point || !Number.isFinite(point.y)) {
            return null;
          }

          return {
            color: item.color,
            label: item.label,
            point,
            text: `${item.label}: ${formatter(point.y)}`,
          };
        })
        .filter(Boolean);

      const guideX = x(hoveredDate);
      guide.attr('x1', guideX).attr('x2', guideX);

      markers
        .selectAll('circle')
        .data(markerRows, (row) => row.label)
        .join('circle')
        .attr('cx', guideX)
        .attr('cy', (row) => y(row.point.y))
        .attr('r', 4)
        .attr('fill', (row) => row.color)
        .attr('stroke', CHART_SURFACE)
        .attr('stroke-width', 1.5);

      drawTooltip(tooltip, {
        innerHeight,
        innerWidth,
        items: markerRows,
        pointerX: guideX,
        pointerY,
        title: formatHoverDate(hoveredDate),
      });
    });
}

function attachAreaHover(chart, options) {
  const { colors, formatter, innerHeight, innerWidth, keys, percent, rows, x } = options;
  const dateValues = rows.map((row) => row.date.getTime());
  if (!dateValues.length) {
    return;
  }

  const rowsByTime = new Map(rows.map((row) => [row.date.getTime(), row]));
  const hoverLayer = chart.append('g').attr('pointer-events', 'none').style('display', 'none');
  const guide = hoverLayer
    .append('line')
    .attr('y1', 0)
    .attr('y2', innerHeight)
    .attr('stroke', CHART_GUIDE)
    .attr('stroke-dasharray', '4 6');
  const tooltip = hoverLayer.append('g');

  chart
    .append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .style('cursor', 'crosshair')
    .on('mouseenter', () => {
      hoverLayer.style('display', null);
    })
    .on('mouseleave', () => {
      hoverLayer.style('display', 'none');
    })
    .on('mousemove', (event) => {
      const [pointerX, pointerY] = d3.pointer(event);
      const hoveredValue = nearestValue(dateValues, x.invert(pointerX).getTime());
      if (!Number.isFinite(hoveredValue)) {
        hoverLayer.style('display', 'none');
        return;
      }

      const row = rowsByTime.get(hoveredValue);
      if (!row) {
        hoverLayer.style('display', 'none');
        return;
      }

      const tooltipRows = keys
        .map((key) => ({
          color: colors[key] || CHART_FALLBACK,
          text: `${key}: ${percent ? `${Number(row[key] || 0).toFixed(1)}%` : formatter(row[key] || 0)}`,
          value: Number(row[key] || 0),
        }))
        .filter((item) => item.value > 0)
        .sort((left, right) => right.value - left.value);

      const guideX = x(row.date);
      guide.attr('x1', guideX).attr('x2', guideX);

      drawTooltip(tooltip, {
        innerHeight,
        innerWidth,
        items: tooltipRows,
        pointerX: guideX,
        pointerY,
        title: formatHoverDate(row.date),
      });
    });
}

function attachRankGrowthHover(chart, options) {
  const { formatter, innerHeight, innerWidth, points, x, y } = options;
  const rankValues = points.map((point) => point.rank).sort((left, right) => left - right);
  if (!rankValues.length) {
    return;
  }

  const pointsByRank = new Map(points.map((point) => [point.rank, point]));
  const hoverLayer = chart.append('g').attr('pointer-events', 'none').style('display', 'none');
  const guide = hoverLayer
    .append('line')
    .attr('y1', 0)
    .attr('y2', innerHeight)
    .attr('stroke', CHART_GUIDE)
    .attr('stroke-dasharray', '4 6');
  const marker = hoverLayer
    .append('circle')
    .attr('r', 4.5)
    .attr('fill', CHART_FALLBACK)
    .attr('stroke', CHART_SURFACE)
    .attr('stroke-width', 1.5);
  const tooltip = hoverLayer.append('g');

  chart
    .append('rect')
    .attr('width', innerWidth)
    .attr('height', innerHeight)
    .attr('fill', 'transparent')
    .style('cursor', 'crosshair')
    .on('mouseenter', () => {
      hoverLayer.style('display', null);
    })
    .on('mouseleave', () => {
      hoverLayer.style('display', 'none');
    })
    .on('mousemove', (event) => {
      const [pointerX, pointerY] = d3.pointer(event);
      const hoveredRank = nearestValue(rankValues, x.invert(pointerX));
      const point = pointsByRank.get(hoveredRank);
      if (!point) {
        hoverLayer.style('display', 'none');
        return;
      }

      const guideX = x(point.rank);
      const guideY = y(point.percentIncrease);
      const percent = `${Number(point.percentIncrease || 0).toFixed(1)}%`;
      const delta = point.finishCount - point.startCount;

      guide.attr('x1', guideX).attr('x2', guideX);
      marker.attr('cx', guideX).attr('cy', guideY);

      drawTooltip(tooltip, {
        innerHeight,
        innerWidth,
        items: [
          { color: CHART_FALLBACK, text: `Increase: ${percent}` },
          { color: CHART_TEXT_SOFT, text: `${point.startLabel}: ${formatter(point.startCount)} old` },
          { color: CHART_TEXT, text: `${point.finishLabel}: ${formatter(point.finishCount)} current` },
          { color: delta >= 0 ? '#717b56' : CHART_FALLBACK, text: `Change: ${delta >= 0 ? '+' : ''}${formatter(delta)}` },
        ],
        pointerX: guideX,
        pointerY,
        title: `Rank ${formatter(point.rank)}`,
      });
    });
}

function chartFrame(svg, minHeight = 320) {
  ensureD3();
  const width = Math.max(svg.clientWidth || svg.parentElement?.clientWidth || 720, 320);
  const height = Math.max(Number(svg.dataset.height || 0) || 0, fullscreenAwareChartHeight(svg, minHeight), 220);
  const root = d3.select(svg);

  root.selectAll('*').remove();
  root.attr('viewBox', `0 0 ${width} ${height}`).attr('preserveAspectRatio', 'xMidYMid meet');

  return {
    height,
    root,
    width,
  };
}

function fullscreenAwareChartHeight(svg, minHeight) {
  const fullscreenTarget = document.fullscreenElement || document.webkitFullscreenElement || null;
  if (!fullscreenTarget || !fullscreenTarget.contains(svg)) {
    return minHeight;
  }

  const targetRect = fullscreenTarget.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  const paddingBottom = Number.parseFloat(window.getComputedStyle(fullscreenTarget).paddingBottom || '0') || 0;
  const availableHeight = Math.floor(targetRect.height - Math.max(0, svgRect.top - targetRect.top) - paddingBottom - 12);
  return Math.max(minHeight, availableHeight);
}

function renderEmpty(svg, message) {
  const { height, root, width } = chartFrame(svg, 220);
  root
    .append('rect')
    .attr('width', width)
    .attr('height', height)
    .attr('rx', 0)
    .attr('fill', CHART_SURFACE)
    .attr('stroke', CHART_STROKE);

  root
    .append('text')
    .attr('x', width / 2)
    .attr('y', height / 2)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 14)
    .attr('font-weight', 600)
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'middle')
    .text(message);
}

function baseChart(svg, minHeight = 320, marginOverrides = null) {
  const { height, root, width } = chartFrame(svg, minHeight);
  const margin = {
    bottom: 46,
    left: 58,
    right: 24,
    top: 18,
    ...(marginOverrides || {}),
  };

  root
    .append('rect')
    .attr('width', width)
    .attr('height', height)
    .attr('rx', 0)
    .attr('fill', CHART_SURFACE)
    .attr('stroke', CHART_STROKE);

  return {
    height,
    innerHeight: height - margin.top - margin.bottom,
    innerWidth: width - margin.left - margin.right,
    margin,
    root,
    width,
  };
}

function tickCount(width) {
  if (width < 420) {
    return 4;
  }

  if (width < 720) {
    return 6;
  }

  return 8;
}

function axisText(selection) {
  selection
    .selectAll('text')
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11);

  selection.selectAll('line').attr('stroke', CHART_STROKE);
  selection.selectAll('path').attr('stroke', CHART_STROKE);
}

export function renderLegendChips(container, items, options = 12) {
  const config = typeof options === 'number' ? { maxItems: options } : options || {};
  const { maxItems = 12, onSelect = null } = config;
  const selectedKeys = Array.isArray(config.selectedKeys)
    ? config.selectedKeys
    : config.selectedKey
      ? [config.selectedKey]
      : [];
  const activeKeys = selectedKeySet(selectedKeys);
  const visibleItems = items.slice(0, maxItems);

  container.innerHTML = '';

  for (const item of visibleItems) {
    const key = itemSelectionKey(item);
    const isActive = activeKeys.has(key);
    const isInactive = activeKeys.size > 0 && !isActive;
    const chip = document.createElement(onSelect ? 'button' : 'span');
    chip.className = 'legend-chip';
    if (onSelect) {
      chip.classList.add('legend-chip--interactive');
      chip.type = 'button';
      chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      chip.title = isActive ? `Remove ${item.label} from selection` : `Add ${item.label} to selection`;
      chip.addEventListener('click', () => {
        onSelect(key);
      });
    }
    if (isActive) {
      chip.classList.add('legend-chip--active');
    }
    if (isInactive) {
      chip.classList.add('legend-chip--inactive');
    }

    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.background = item.color;

    chip.append(swatch, document.createTextNode(item.label));
    container.append(chip);
  }

  if (items.length > maxItems) {
    const moreChip = document.createElement('span');
    moreChip.className = 'legend-chip legend-chip--muted';
    moreChip.textContent = `+${items.length - maxItems} more`;
    container.append(moreChip);
  }
}

export function renderBarChart(svg, options) {
  const {
    bars = [],
    emptyMessage = 'No data available for this chart.',
    formatter = numberFormatter,
    valueLabel = 'Value',
  } = options || {};
  const rows = bars.filter((bar) => Number.isFinite(bar.value));

  if (!rows.length) {
    renderEmpty(svg, emptyMessage);
    return;
  }

  svg.dataset.height = `${Math.max(320, rows.length * 34 + 92)}`;
  const { height, innerHeight, innerWidth, margin, root } = baseChart(svg, 320, {
    bottom: 52,
    left: 112,
    right: 56,
    top: 24,
  });
  const chart = root.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);
  const y = d3
    .scaleBand()
    .domain(rows.map((row) => row.label))
    .range([0, innerHeight])
    .padding(0.22);
  const maxValue = d3.max(rows, (row) => row.value) || 1;
  const x = d3.scaleLinear().domain([0, Math.max(maxValue, 1) * 1.08]).nice().range([0, innerWidth]);
  const tickValues = x.ticks(5);

  chart
    .append('g')
    .selectAll('line')
    .data(tickValues)
    .join('line')
    .attr('x1', (tick) => x(tick))
    .attr('x2', (tick) => x(tick))
    .attr('y1', 0)
    .attr('y2', innerHeight)
    .attr('stroke', CHART_GRID)
    .attr('stroke-dasharray', '4 6');

  const barGroups = chart
    .append('g')
    .selectAll('g')
    .data(rows)
    .join('g')
    .attr('transform', (row) => `translate(0, ${y(row.label)})`);

  barGroups
    .append('rect')
    .attr('width', (row) => x(row.value))
    .attr('height', y.bandwidth())
    .attr('rx', 0)
    .attr('fill', CHART_FALLBACK);

  barGroups
    .append('text')
    .attr('x', (row) => Math.min(innerWidth - 4, x(row.value) + 10))
    .attr('y', y.bandwidth() / 2)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('font-weight', 700)
    .attr('dominant-baseline', 'middle')
    .text((row) => formatter(row.value));

  barGroups.append('title').text((row) => `${row.label}: ${formatter(row.value)} ${valueLabel.toLowerCase()}`);

  const xAxis = chart
    .append('g')
    .attr('transform', `translate(0, ${innerHeight})`)
    .call(d3.axisBottom(x).ticks(5).tickSizeOuter(0).tickFormat((value) => formatter(value)));
  axisText(xAxis);

  const yAxis = chart.append('g').call(d3.axisLeft(y).tickSizeOuter(0));
  axisText(yAxis);

  chart
    .append('text')
    .attr('x', innerWidth)
    .attr('y', innerHeight + 42)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('text-anchor', 'end')
    .text(valueLabel);

  root
    .append('text')
    .attr('x', margin.left)
    .attr('y', height - 14)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 10)
    .text('Bars show how many artists fall into each scrobble-count range.');
}

export function renderRankGrowthChart(svg, options) {
  const {
    emptyMessage = 'No rank growth data available for this chart.',
    formatter = numberFormatter,
    rows = [],
  } = options || {};
  const points = rows.filter((row) => Number.isFinite(row.rank) && Number.isFinite(row.percentIncrease));

  if (!points.length) {
    renderEmpty(svg, emptyMessage);
    return;
  }

  const { height, innerHeight, innerWidth, margin, root } = baseChart(svg, 340, {
    bottom: 52,
    left: 64,
    right: 28,
    top: 24,
  });
  const chart = root.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);
  const rankMax = d3.max(points, (point) => point.rank) || 1;
  const percentMin = Math.min(0, d3.min(points, (point) => point.percentIncrease) || 0);
  const percentMax = Math.max(1, d3.max(points, (point) => point.percentIncrease) || 1);
  const x = d3.scaleLinear().domain([1, Math.max(2, rankMax)]).nice().range([0, innerWidth]);
  const y = d3.scaleLinear().domain([percentMin, percentMax * 1.08]).nice().range([innerHeight, 0]);
  const yTicks = y.ticks(5);

  chart
    .append('g')
    .selectAll('line')
    .data(yTicks)
    .join('line')
    .attr('x1', 0)
    .attr('x2', innerWidth)
    .attr('y1', (tick) => y(tick))
    .attr('y2', (tick) => y(tick))
    .attr('stroke', CHART_GRID)
    .attr('stroke-dasharray', '4 6');

  chart
    .append('path')
    .datum(points)
    .attr('fill', 'none')
    .attr('stroke', CHART_FALLBACK)
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
    .attr('stroke-width', 2.5)
    .attr(
      'd',
      d3
        .line()
        .x((point) => x(point.rank))
        .y((point) => y(point.percentIncrease))
        .curve(d3.curveMonotoneX),
    );

  chart
    .append('g')
    .selectAll('circle')
    .data(points.filter((_, index) => points.length <= 80 || index % Math.ceil(points.length / 80) === 0))
    .join('circle')
    .attr('cx', (point) => x(point.rank))
    .attr('cy', (point) => y(point.percentIncrease))
    .attr('r', 3)
    .attr('fill', CHART_FALLBACK)
    .append('title')
    .text(
      (point) =>
        `Rank ${formatter(point.rank)}: ${Math.trunc(point.percentIncrease)}% (${point.startLabel}: ${formatter(
          point.startCount,
        )} to ${point.finishLabel}: ${formatter(point.finishCount)})`,
    );

  attachRankGrowthHover(chart, {
    formatter,
    innerHeight,
    innerWidth,
    points,
    x,
    y,
  });

  const xAxis = chart
    .append('g')
    .attr('transform', `translate(0, ${innerHeight})`)
    .call(d3.axisBottom(x).ticks(tickCount(innerWidth)).tickSizeOuter(0).tickFormat((value) => formatter(Math.round(value))));
  axisText(xAxis);

  const yAxis = chart
    .append('g')
    .call(d3.axisLeft(y).ticks(5).tickFormat((value) => `${Math.round(value)}%`));
  axisText(yAxis);

  chart
    .append('text')
    .attr('x', -innerHeight / 2)
    .attr('y', -46)
    .attr('transform', 'rotate(-90)')
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('font-weight', 600)
    .text('Scrobble increase');

  chart
    .append('text')
    .attr('x', innerWidth)
    .attr('y', innerHeight + 42)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('text-anchor', 'end')
    .text('Rank position');

  root
    .append('text')
    .attr('x', margin.left)
    .attr('y', height - 14)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 10)
    .text('Hover anywhere on the chart for exact rank-growth values.');
}

export function renderLineChart(svg, options) {
  const { emptyMessage = 'No data available for this chart.', formatter = numberFormatter, selectedKeys = [], series = [] } = options || {};
  const visibleSeries = filterSelectedItems(series, selectedKeys);
  const points = visibleSeries.flatMap((item) => item.values || []);

  if (!points.length) {
    renderEmpty(svg, emptyMessage);
    return;
  }

  const { height, innerHeight, innerWidth, margin, root } = baseChart(svg, 320);
  const chart = root.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);
  const xDomain = d3.extent(points, (point) => point.x);
  const yMax = d3.max(points, (point) => point.y) || 1;
  const x = d3.scaleTime().domain(xDomain).range([0, innerWidth]);
  const y = d3.scaleLinear().domain([0, yMax * 1.08 || 1]).nice().range([innerHeight, 0]);

  const yTicks = y.ticks(5);
  chart
    .append('g')
    .selectAll('line')
    .data(yTicks)
    .join('line')
    .attr('x1', 0)
    .attr('x2', innerWidth)
    .attr('y1', (tick) => y(tick))
    .attr('y2', (tick) => y(tick))
    .attr('stroke', CHART_GRID)
    .attr('stroke-dasharray', '4 6');

  const line = d3
    .line()
    .defined((point) => Number.isFinite(point.y))
    .x((point) => x(point.x))
    .y((point) => y(point.y))
    .curve(d3.curveMonotoneX);

  for (const item of visibleSeries) {
    chart
      .append('path')
      .datum(item.values)
      .attr('fill', 'none')
      .attr('stroke', item.color)
      .attr('stroke-opacity', 1)
      .attr('stroke-linecap', 'round')
      .attr('stroke-linejoin', 'round')
      .attr('stroke-width', 2.4)
      .attr('d', line);

    if ((item.values || []).length <= 48) {
      chart
        .append('g')
        .selectAll('circle')
        .data(item.values)
        .join('circle')
        .attr('cx', (point) => x(point.x))
        .attr('cy', (point) => y(point.y))
        .attr('r', 2.5)
        .attr('fill', item.color)
        .attr('fill-opacity', 1)
        .append('title')
        .text((point) => `${item.label}: ${formatter(point.y)}`);
    }
  }

  attachLineHover(chart, {
    formatter,
    innerHeight,
    innerWidth,
    series: visibleSeries,
    x,
    y,
  });

  const xAxis = chart
    .append('g')
    .attr('transform', `translate(0, ${innerHeight})`)
    .call(d3.axisBottom(x).ticks(tickCount(innerWidth)).tickSizeOuter(0));
  axisText(xAxis);

  const yAxis = chart
    .append('g')
    .call(d3.axisLeft(y).ticks(5).tickFormat((value) => formatter(value)));
  axisText(yAxis);

  chart
    .append('text')
    .attr('x', -innerHeight / 2)
    .attr('y', -42)
    .attr('transform', 'rotate(-90)')
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('font-weight', 600)
    .text(options?.yLabel || 'Count');

  chart
    .append('text')
    .attr('x', innerWidth)
    .attr('y', innerHeight + 40)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('text-anchor', 'end')
    .text('Date');

  root
    .append('text')
    .attr('x', margin.left)
    .attr('y', height - 14)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 10)
    .text('Hover anywhere on the chart for exact values.');
}

export function renderStackedAreaChart(svg, options) {
  const {
    colors = {},
    emptyMessage = 'No data available for this chart.',
    formatter = numberFormatter,
    keys = [],
    percent = false,
    rows = [],
    selectedKeys = [],
  } = options || {};
  const visibleKeys = filterSelectedKeys(keys, selectedKeys);

  if (!rows.length || !visibleKeys.length) {
    renderEmpty(svg, emptyMessage);
    return;
  }

  const { height, innerHeight, innerWidth, margin, root } = baseChart(svg, 320);
  const chart = root.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);
  const stack = d3.stack().keys(visibleKeys);
  const stackedSeries = stack(rows);
  const x = d3
    .scaleTime()
    .domain(d3.extent(rows, (row) => row.date))
    .range([0, innerWidth]);
  const yMax = d3.max(stackedSeries, (series) => d3.max(series, (point) => point[1])) || 1;
  const y = d3.scaleLinear().domain([0, percent ? 100 : yMax * 1.04]).nice().range([innerHeight, 0]);

  chart
    .append('g')
    .selectAll('line')
    .data(y.ticks(5))
    .join('line')
    .attr('x1', 0)
    .attr('x2', innerWidth)
    .attr('y1', (tick) => y(tick))
    .attr('y2', (tick) => y(tick))
    .attr('stroke', CHART_GRID)
    .attr('stroke-dasharray', '4 6');

  const area = d3
    .area()
    .x((point) => x(point.data.date))
    .y0((point) => y(point[0]))
    .y1((point) => y(point[1]))
    .curve(d3.curveMonotoneX);

  chart
    .selectAll('path.area-series')
    .data(stackedSeries)
    .join('path')
    .attr('class', 'area-series')
    .attr('fill', (series) => colors[series.key] || CHART_FALLBACK)
    .attr('fill-opacity', 0.84)
    .attr('stroke', (series) => colors[series.key] || CHART_FALLBACK)
    .attr('stroke-opacity', 0.95)
    .attr('stroke-width', 1.1)
    .attr('d', area)
    .append('title')
    .text((series) => series.key);

  attachAreaHover(chart, {
    colors,
    formatter,
    innerHeight,
    innerWidth,
    keys: visibleKeys,
    percent,
    rows,
    x,
  });

  const xAxis = chart
    .append('g')
    .attr('transform', `translate(0, ${innerHeight})`)
    .call(d3.axisBottom(x).ticks(tickCount(innerWidth)).tickSizeOuter(0));
  axisText(xAxis);

  const yAxis = chart
    .append('g')
    .call(d3.axisLeft(y).ticks(5).tickFormat((value) => (percent ? `${Math.round(value)}%` : formatter(value))));
  axisText(yAxis);

  chart
    .append('text')
    .attr('x', -innerHeight / 2)
    .attr('y', -42)
    .attr('transform', 'rotate(-90)')
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('font-weight', 600)
    .text(percent ? 'Share of listens' : 'Listens');

  chart
    .append('text')
    .attr('x', innerWidth)
    .attr('y', innerHeight + 40)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('text-anchor', 'end')
    .text('Date');

  root
    .append('text')
    .attr('x', margin.left)
    .attr('y', height - 14)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 10)
    .text(
      percent
        ? 'Hover to inspect the percentage mix on each date bucket.'
        : 'Hover to inspect the listening totals for each date bucket.',
    );
}

function truncateRaceLabel(value, limit = 28) {
  const text = `${value || ''}`.trim();
  if (text.length <= limit) {
    return text;
  }

  return `${text.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

const BAR_RACE_CHARTS = new WeakMap();

function measureChartFrame(svg, minHeight = 320) {
  ensureD3();
  const width = Math.max(svg.clientWidth || svg.parentElement?.clientWidth || 720, 320);
  const height = Math.max(Number(svg.dataset.height || 0) || 0, fullscreenAwareChartHeight(svg, minHeight), 220);
  const root = d3.select(svg);
  root.attr('viewBox', `0 0 ${width} ${height}`).attr('preserveAspectRatio', 'xMidYMid meet');
  return {
    height,
    root,
    width,
  };
}

function buildBarRaceLayout(svg, rows, topCount) {
  const slotCount = Math.max(rows.length, Number(topCount) || rows.length, 1);
  const fullscreenTarget = document.fullscreenElement || document.webkitFullscreenElement || null;
  const isFullscreen = Boolean(fullscreenTarget && fullscreenTarget.contains(svg));
  const baseHeight = 440;
  const extraRowHeight = isFullscreen ? 22 : 17;
  const maxHeight = isFullscreen ? 1560 : 1180;
  const frame = measureChartFrame(svg, Math.min(maxHeight, baseHeight + Math.max(0, slotCount - 5) * extraRowHeight));
  const hasSecondary = rows.some((row) => row.secondary);
  const longestPrimaryLength =
    d3.max(rows, (row) => `${row.currentRank}. ${row.label || ''}`.length) || 0;
  const longestSecondaryLength = d3.max(rows, (row) => `${row.secondary || ''}`.length) || 0;
  const estimatedPrimaryWidth = longestPrimaryLength * 7.4;
  const estimatedSecondaryWidth = longestSecondaryLength * 6.3;
  const estimatedLabelWidth = Math.max(estimatedPrimaryWidth, estimatedSecondaryWidth);
  const minBarWidth = frame.width < 620 ? 170 : 240;
  const rightMargin = frame.width < 620 ? 62 : 92;
  const minLabelMargin = frame.width < 520 ? 112 : 138;
  const maxLabelMargin = Math.max(minLabelMargin, Math.min(Math.floor(frame.width * 0.34), frame.width - minBarWidth - rightMargin));
  const margin = {
    bottom: 46,
    left: clamp(estimatedLabelWidth + 42, minLabelMargin, maxLabelMargin),
    right: rightMargin,
    top: 28,
  };
  const innerHeight = frame.height - margin.top - margin.bottom;
  const innerWidth = frame.width - margin.left - margin.right;
  const slotHeight = innerHeight / slotCount;
  const barHeight = Math.min(56, slotHeight * 0.72);
  const showSecondary = hasSecondary && slotHeight >= 32;
  const labelOffset = showSecondary ? 7 : 0;
  const labelLimit = Math.max(20, Math.floor((margin.left - 40) / 7.1));
  const secondaryLimit = Math.max(20, Math.floor((margin.left - 40) / 6.4));
  const primaryFontSize = clamp(slotHeight * 0.31, 10, 13.5);
  const secondaryFontSize = clamp(slotHeight * 0.24, 8, 10.5);
  const valueFontSize = clamp(slotHeight * 0.28, 9, 12);

  return {
    ...frame,
    barHeight,
    hasSecondary,
    innerHeight,
    innerWidth,
    labelLimit,
    labelOffset,
    margin,
    primaryFontSize,
    secondaryLimit,
    secondaryFontSize,
    showSecondary,
    slotCount,
    slotHeight,
    valueFontSize,
    yForRank(rank) {
      return (rank - 1) * slotHeight + (slotHeight - barHeight) / 2;
    },
  };
}

function createBarRaceChart(svg, layout, carry = {}) {
  const { height, margin, root, width } = layout;
  root.selectAll('*').remove();

  const background = root
    .append('rect')
    .attr('width', width)
    .attr('height', height)
    .attr('rx', 0)
    .attr('fill', CHART_SURFACE)
    .attr('stroke', CHART_STROKE);

  const chart = root.append('g').attr('class', 'bar-race-chart').attr('transform', `translate(${margin.left}, ${margin.top})`);
  const grid = chart.append('g').attr('class', 'bar-race-grid');
  const rowsLayer = chart.append('g').attr('class', 'bar-race-rows');
  const axis = chart.append('g').attr('class', 'bar-race-axis');
  const frameText = root
    .append('text')
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 12)
    .attr('font-weight', 600);
  const xLabel = root
    .append('text')
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 11)
    .attr('text-anchor', 'end');
  const footnote = root
    .append('text')
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 10);

  const state = {
    axis,
    background,
    chart,
    footnote,
    frameText,
    grid,
    lastMaxCount: carry.lastMaxCount || 1,
    lastRowsByKey: new Map(carry.lastRowsByKey || []),
    layoutKey: '',
    root,
    rowsLayer,
    xLabel,
  };

  BAR_RACE_CHARTS.set(svg, state);
  return state;
}

function raceValueLabelPosition(innerWidth, scaledCount) {
  if (scaledCount > innerWidth - 44) {
    return {
      anchor: 'end',
      x: Math.max(0, scaledCount - 10),
    };
  }

  return {
    anchor: 'start',
    x: Math.min(innerWidth - 4, scaledCount + 10),
  };
}

function contrastTextColor(fill) {
  const rgb = d3.rgb(fill);
  const channels = [rgb.r, rgb.g, rgb.b].map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance < 0.2 ? CHART_SURFACE : CHART_TEXT;
}

export function renderBarRaceChart(svg, options) {
  const {
    animate = true,
    colors = {},
    currentFrame = null,
    durationMs = 240,
    emptyMessage = 'No data available for this chart.',
    formatter = numberFormatter,
    frameLabel = '',
    topCount = 5,
  } = options || {};
  const entries = Array.isArray(currentFrame?.entries) ? currentFrame.entries : [];

  if (!entries.length) {
    BAR_RACE_CHARTS.delete(svg);
    renderEmpty(svg, emptyMessage);
    return;
  }

  const rows = entries.map((entry, index) => ({
    ...entry,
    currentRank: index + 1,
  }));
  const layout = buildBarRaceLayout(svg, rows, topCount);
  const currentMax = d3.max(rows, (entry) => entry.count) || 1;
  const x = d3.scaleLinear().domain([0, Math.max(currentMax, 1) * 1.08]).range([0, layout.innerWidth]);
  const tickValues = x.ticks(5);
  const previousState = BAR_RACE_CHARTS.get(svg);
  const carryState = {
    lastMaxCount: previousState?.lastMaxCount || currentMax,
    lastRowsByKey: previousState?.lastRowsByKey || new Map(),
  };
  const layoutKey = [
    layout.width,
    layout.height,
    layout.margin.left,
    layout.margin.right,
    layout.slotCount,
    layout.barHeight,
  ].join('|');

  let chartState = previousState;
  if (!chartState || chartState.layoutKey !== layoutKey) {
    chartState = createBarRaceChart(svg, layout, carryState);
    chartState.layoutKey = layoutKey;
  }

  chartState.background.attr('width', layout.width).attr('height', layout.height);
  chartState.chart.attr('transform', `translate(${layout.margin.left}, ${layout.margin.top})`);
  chartState.frameText.attr('x', layout.margin.left).attr('y', 18).text(frameLabel);
  chartState.xLabel.attr('x', layout.width - layout.margin.right).attr('y', 18).text('Listens');
  chartState.footnote
    .attr('x', layout.margin.left)
    .attr('y', layout.height - 14)
    .text('Use the play control or scrubber to move through ranked snapshots over time.');

  chartState.root.interrupt('bar-race');
  chartState.grid.selectAll('*').interrupt('bar-race');
  chartState.rowsLayer.selectAll('*').interrupt('bar-race');
  chartState.axis.interrupt('bar-race');

  chartState.grid
    .selectAll('line')
    .data(tickValues, (tick) => `${tick}`)
    .join(
      (enter) =>
        enter
          .append('line')
          .attr('stroke', CHART_GRID)
          .attr('stroke-dasharray', '4 6')
          .attr('x1', (tick) => x(tick))
          .attr('x2', (tick) => x(tick))
          .attr('y1', 0)
          .attr('y2', layout.innerHeight),
      (update) => update,
      (exit) => exit.remove(),
    )
    .attr('x1', (tick) => x(tick))
    .attr('x2', (tick) => x(tick))
    .attr('y2', layout.innerHeight);

  chartState.axis.attr('transform', `translate(0, ${layout.innerHeight})`).call(
    d3.axisBottom(x).ticks(5).tickSizeOuter(0).tickFormat((value) => formatter(Math.round(value))),
  );
  axisText(chartState.axis);

  const previousRowsByKey = chartState.lastRowsByKey || new Map();
  const transition = d3.transition('bar-race').duration(Math.max(0, Number(durationMs) || 0)).ease(d3.easeLinear);
  const shouldAnimate = animate && durationMs > 0;

  const rowGroups = chartState.rowsLayer.selectAll('g.race-row').data(rows, (row) => row.key);
  const entering = rowGroups
    .enter()
    .append('g')
    .attr('class', 'race-row')
    .style('opacity', 0.001)
    .attr('transform', (row) => {
      const previousRow = previousRowsByKey.get(row.key);
      const startRank = previousRow?.currentRank || Math.min(layout.slotCount + 0.6, row.currentRank + 1);
      return `translate(0, ${layout.yForRank(startRank)})`;
    });

  entering
    .append('rect')
    .attr('class', 'race-row__bar')
    .attr('x', 0)
    .attr('y', 0)
    .attr('width', (row) => x(previousRowsByKey.get(row.key)?.count || 0));

  entering.append('text').attr('class', 'race-row__label-primary');
  entering.append('text').attr('class', 'race-row__label-secondary');
  entering.append('text').attr('class', 'race-row__value');
  entering.append('title');

  rowGroups
    .exit()
    .each(function storeExitRow(row) {
      previousRowsByKey.set(row.key, row);
    })
    .transition(transition)
    .style('opacity', 0)
    .attr('transform', () => `translate(0, ${layout.yForRank(layout.slotCount + 0.6)})`)
    .remove();

  const merged = entering.merge(rowGroups).sort((left, right) => left.currentRank - right.currentRank);

  merged
    .select('.race-row__bar')
    .attr('height', layout.barHeight)
    .attr('rx', 0)
    .attr('fill', (row) => colors[row.key] || CHART_FALLBACK)
    .attr('fill-opacity', 0.9)
    .attr('stroke', CHART_SURFACE);

  merged
    .select('.race-row__label-primary')
    .attr('x', -12)
    .attr('y', layout.barHeight / 2 - layout.labelOffset)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', layout.primaryFontSize)
    .attr('font-weight', 700)
    .attr('text-anchor', 'end')
    .attr('dominant-baseline', 'middle')
    .text((row) => `${row.currentRank}. ${truncateRaceLabel(row.label, layout.labelLimit)}`);

  merged
    .select('.race-row__label-secondary')
    .attr('x', -12)
    .attr('y', layout.barHeight / 2 + 12)
    .attr('fill', CHART_TEXT_SOFT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', layout.secondaryFontSize)
    .attr('font-weight', 500)
    .attr('text-anchor', 'end')
    .attr('dominant-baseline', 'middle')
    .style('display', (row) => (layout.showSecondary && row.secondary ? null : 'none'))
    .text((row) => (layout.showSecondary && row.secondary ? truncateRaceLabel(row.secondary, layout.secondaryLimit) : ''));

  merged
    .select('.race-row__value')
    .attr('y', layout.barHeight / 2)
    .attr('fill', (row) =>
      raceValueLabelPosition(layout.innerWidth, x(row.count)).anchor === 'end'
        ? contrastTextColor(colors[row.key] || CHART_FALLBACK)
        : CHART_TEXT,
    )
    .attr('font-family', CHART_FONT)
    .attr('font-size', layout.valueFontSize)
    .attr('font-weight', 700)
    .attr('dominant-baseline', 'middle');

  merged.select('title').text((row) => `${row.label}${row.secondary ? ` — ${row.secondary}` : ''}: ${formatter(row.count)}`);

  if (shouldAnimate) {
    merged.transition(transition).style('opacity', 1).attr('transform', (row) => `translate(0, ${layout.yForRank(row.currentRank)})`);

    merged
      .select('.race-row__bar')
      .transition(transition)
      .attr('width', (row) => x(row.count));

    merged
      .select('.race-row__value')
      .transition(transition)
      .attr('x', (row) => raceValueLabelPosition(layout.innerWidth, x(row.count)).x)
      .attr('text-anchor', (row) => raceValueLabelPosition(layout.innerWidth, x(row.count)).anchor)
      .tween('text', function tweenValue(row) {
        const previousCount = previousRowsByKey.get(row.key)?.count || 0;
        const interpolate = d3.interpolateNumber(previousCount, row.count);

        return (tick) => {
          this.textContent = formatter(Math.round(interpolate(tick)));
        };
      });
  } else {
    merged.style('opacity', 1).attr('transform', (row) => `translate(0, ${layout.yForRank(row.currentRank)})`);
    merged.select('.race-row__bar').attr('width', (row) => x(row.count));
    merged
      .select('.race-row__value')
      .attr('x', (row) => raceValueLabelPosition(layout.innerWidth, x(row.count)).x)
      .attr('text-anchor', (row) => raceValueLabelPosition(layout.innerWidth, x(row.count)).anchor)
      .text((row) => formatter(row.count));
  }

  chartState.lastMaxCount = currentMax;
  chartState.lastRowsByKey = new Map(rows.map((row) => [row.key, { ...row }]));
}
