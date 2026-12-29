const d3 = window.d3;
const CHART_FONT = "'Radio Canada', sans-serif";
const CHART_SURFACE = '#ffffff';
const CHART_STROKE = 'none';
const CHART_GRID = '#e6e8eb';
const CHART_TEXT = '#14161a';
const CHART_TEXT_SOFT = '#5c626b';
const CHART_FALLBACK = '#2a5bd7';
const CHART_TOOLTIP_BG = '#ffffff';
const CHART_TOOLTIP_BORDER = '#14161a';
const CHART_GUIDE = '#e0261b';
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
    .attr('font-size', 12.5)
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
      .attr('font-size', 12.5)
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
    .attr('stroke', CHART_GUIDE);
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
    .attr('stroke', CHART_GUIDE);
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
    .attr('stroke', CHART_GUIDE);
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
          { color: delta >= 0 ? '#00734c' : '#c22a17', text: `Change: ${delta >= 0 ? '+' : ''}${formatter(delta)}` },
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
    .attr('font-size', 12.5);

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
  const { innerHeight, innerWidth, margin, root } = baseChart(svg, 320, {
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
    .attr('stroke', CHART_GRID);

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
    .attr('font-size', 12.5)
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
    .attr('font-size', 12.5)
    .attr('text-anchor', 'end')
    .text(valueLabel);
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

  const { innerHeight, innerWidth, margin, root } = baseChart(svg, 340, {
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
    .attr('stroke', CHART_GRID);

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
    .attr('font-size', 12.5)
    .attr('font-weight', 600)
    .text('Growth');

  chart
    .append('text')
    .attr('x', innerWidth)
    .attr('y', innerHeight + 42)
    .attr('fill', CHART_TEXT)
    .attr('font-family', CHART_FONT)
    .attr('font-size', 12.5)
    .attr('text-anchor', 'end')
    .text('Rank position');
}

export function renderLineChart(svg, options) {
  const { emptyMessage = 'No data available for this chart.', formatter = numberFormatter, selectedKeys = [], series = [] } = options || {};
  const visibleSeries = filterSelectedItems(series, selectedKeys);
  const points = visibleSeries.flatMap((item) => item.values || []);

  if (!points.length) {
    renderEmpty(svg, emptyMessage);
    return;
  }

  const { innerHeight, innerWidth, margin, root } = baseChart(svg, 320);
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
    .attr('stroke', CHART_GRID);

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
    .attr('font-size', 12.5)
    .attr('font-weight', 600)
    .text(options?.yLabel || 'Count');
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

  const { innerHeight, innerWidth, margin, root } = baseChart(svg, 320);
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
    .attr('stroke', CHART_GRID);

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
    .attr('font-size', 12.5)
    .attr('font-weight', 600)
    .text(percent ? 'Share of plays' : 'Plays');
}
