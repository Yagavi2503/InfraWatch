let exportUrl;
function refresh() {
  const last = trace[Math.floor(Number($('elapsed').value) / 3)];
  const end = last.ts;
  const start = end - Number($('minutes').value) * 60;
  const rows = trace.filter(row => row.ts >= start && row.ts <= end);
  const summary = {};
  const series = {};
  for (const key of Object.keys(metrics)) {
    const sorted = rows.map(row => row[key]).sort((a, b) => a - b);
    summary[key] = {current: last[key], peak: sorted.at(-1), p95: sorted[Math.ceil(sorted.length * .95) - 1]};
    series[key] = rows.map(row => [row.ts, row[key]]);
  }
  snapshot = {end, start, summary, series, last: end, count: rows.length, trigger: 85,
    incidents: last.events.filter(event => event.ended === null || event.ended >= start)};
  const csv = ['ts,cpu,memory,disk,network', ...rows.map(r => [r.ts,r.cpu,r.memory,r.disk,r.network].join(','))];
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = URL.createObjectURL(new Blob([csv.join('\n')], {type:'text/csv'}));
  $('download').href = exportUrl;
  $('download').download = 'infrawatch-replay.csv';
  $('status').textContent = 'Synthetic data · Drag the replay slider or select a metric to explore the incident.';
  draw();
}

