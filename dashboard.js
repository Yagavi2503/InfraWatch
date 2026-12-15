'use strict';

const $ = id => document.getElementById(id);
const metrics = { cpu: 'CPU', memory: 'Memory', disk: 'Root disk', network: 'Network' };
const clock = ts => new Date(ts * 1000).toLocaleTimeString([], { hour12: false });
const format = (value, metric) => {
  if (value == null) return '—';
  if (metric !== 'network') return value.toFixed(1) + '%';
  return value >= 1024 ? (value / 1024).toFixed(1) + ' MiB/s' : value.toFixed(1) + ' KiB/s';
};

let snapshot;
let metric = 'cpu';
let pinned = null;
let pending;
const cards = new Map();

for (const [key, title] of Object.entries(metrics)) {
  const button = document.createElement('button');
  button.className = 'metric';
  button.innerHTML = title + '<strong>—</strong><span class="caption">Waiting</span>' +
    '<svg viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true"></svg>';
  button.onclick = () => selectMetric(key);
  cards.set(key, button);
  $('cards').append(button);
}

function selectMetric(key) {
  metric = key;
  draw();
}

function line(points, x, y) {
  let move = true;
  return points.map(point => {
    if (!point) {
      move = true;
      return '';
    }
    const command = move ? 'M' : 'L';
    move = false;
    return command + x(point[0]).toFixed(2) + ',' + y(point[1]).toFixed(2);
  }).join(' ');
}

function pin(ts) {
  stopReplay();
  pending?.abort();
  pending = null;
  pinned = ts;
  $('pause').textContent = 'Resume';
  $('status').textContent = 'Inspecting a snapshot · Live collection continues.';
}

function plot() {
  const {end, series, summary, trigger, start} = snapshot;
  const data = series[metric];
  const points = data.filter(Boolean);
  const network = metric === 'network';
  const max = network ? Math.max(1, Math.ceil(summary.network?.peak || 0)) : 100;
  const x = t => 75 + 658 * (t - start) / (end - start);
  const y = value => 242 - 222 * value / max;
  const label = (left, top, text, anchor = 'end') =>
    `<text x="${left}" y="${top}" fill="#536b76" font-size="14" text-anchor="${anchor}">${text}</text>`;

  let markup = '';
  for (let i = 0; i <= 4; i++) {
    const value = max * i / 4;
    const axis = network ? Intl.NumberFormat('en', {notation:'compact'}).format(value) : value + '%';
    markup += `<path d="M75 ${y(value)}H733" stroke="#dce5e8"/>`;
    markup += label(65, y(value) + 5, axis);
    markup += label(x(start + (end - start) * i / 4), 274,
      clock(start + (end - start) * i / 4).slice(0, 5), 'middle');
  }
  if (!network) {
    markup += `<path d="M75 ${y(trigger)}H733" stroke="#c65b39" stroke-dasharray="5 5"/>`;
  }
  markup += `<path d="${line(data,x,y)}" fill="none" stroke="#007b6b" stroke-width="2.5"/>`;
  if (points.length) {
    const index = pinned === null ? points.length - 1 :
      points.reduce((best, p, i) => Math.abs(p[0]-pinned) < Math.abs(points[best][0]-pinned) ? i : best, 0);
    const [ts, value] = points[index];
    markup += `<path d="M${x(ts)} 20V242" stroke="#749099" stroke-dasharray="3 5"/>
      <circle cx="${x(ts)}" cy="${y(value)}" r="5" fill="#006d61" stroke="white"/>`;
    $('cursor').max = points.length - 1;
    $('cursor').value = index;
    $('reading').textContent = clock(ts) + ' · ' + format(value, metric);
  }
  $('replay').hidden = !points.length;
  $('chart').innerHTML = markup;
  $('chart').setAttribute('aria-label', metrics[metric] + ' history. ' + $('stats').textContent);
}

function draw() {
  if (!snapshot) return;
  const {summary, count, incidents, series, start, end} = snapshot;
  for (const [key, button] of cards) {
    const stats = summary[key];
    button.setAttribute('aria-pressed', String(key === metric));
    button.querySelector('strong').textContent = format(stats?.current, key);
    button.querySelector('.caption').textContent = 'P95  ' + format(stats?.p95, key);
    const max = key === 'network' ? Math.max(1, stats?.peak || 0) : 100;
    const path = line(series[key], t => 200 * (t-start)/(end-start), v => 34-32*v/max);
    button.querySelector('svg').innerHTML =
      `<path d="${path}" fill="none" stroke="#008475" stroke-width="1.8"/>`;
  }
  $('title').textContent = metrics[metric] + (metric === 'network' ? ' · KiB/s' : ' usage');
  $('sampleCount').textContent = count.toLocaleString() + (count === 1 ? ' reading' : ' readings');
  $('stats').textContent = 'Peak ' + format(summary[metric]?.peak, metric) +
    (metric === 'network' ? ' · Inbound + outbound' : ' · Dashed line at ' + snapshot.trigger + '%');
  plot();
  $('open').textContent = incidents.filter(i => !i.ended).length + ' open';
  const events = $('events');
  events.replaceChildren();
  if (!incidents.length) events.textContent = count ? 'No sustained pressure in this window.' : 'Waiting for readings.';
  for (const event of incidents) {
    const button = document.createElement('button');
    button.className = 'event';
    const duration = (event.ended ?? snapshot.last) - event.started;
    button.innerHTML = `<span class="${event.state}">${metrics[event.metric]} · ${event.state}</span>
      <span class="caption">${clock(event.started)} · ${Math.floor(duration/60)}m ${duration%60}s</span>
      <span class="caption">Peak ${format(event.peak,event.metric)}</span>`;
    button.onclick = () => {
      pin(Math.max(start, event.started));
      selectMetric(event.metric);
    };
    events.append(button);
  }
}

async function refresh() {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  const source = $('source').value;
  const query = new URLSearchParams({source, minutes: $('minutes').value});
  if (source === 'demo') query.set('elapsed', $('elapsed').value);
  const timeout = setTimeout(() => request.abort(), 8000);
  try {
    const response = await fetch('/api/window?' + query, {signal: request.signal, cache:'no-store'});
    if (!response.ok) throw Error(response.status);
    const result = await response.json();
    if (request !== pending) return;
    snapshot = result;
    $('scope').textContent = source === 'demo' ? 'SIMULATED INCIDENTS' : 'LOCAL HOST';
    $('status').className = result.stale ? 'alert' : '';
    $('status').textContent = source === 'demo' ? 'Synthetic trace · Drag the timeline to review the CPU surge.' :
      result.stale ? 'No fresh sample · Check the collector.' : 'Collecting · Last reading ' + clock(result.last);
    $('download').href = '/api/export.csv?' + query;
    draw();
  } catch {
    if (request === pending) {
      $('status').className = 'alert';
      $('status').textContent = 'Update failed · Displayed readings may be out of date.';
    }
  } finally {
    clearTimeout(timeout);
    if (request === pending) pending = null;
  }
}

$('cursor').oninput = () => {
  pin(snapshot.series[metric].filter(Boolean)[Number($('cursor').value)][0]);
  plot();
};
$('pause').onclick = () => {
  if (pinned !== null) {
    pinned = null;
    refresh();
  } else if (snapshot) {
    pin(snapshot.last ?? snapshot.end);
    $('status').textContent = 'View paused · Collection continues.';
  }
  $('pause').textContent = pinned === null ? 'Pause' : 'Resume';
};
$('source').onchange = $('minutes').onchange = () => {
  stopReplay();
  $('simulation').hidden = $('source').value !== 'demo';
  pinned = null;
  $('pause').textContent = 'Pause';
  refresh();
};
let playback;
function stopReplay() {
  clearInterval(playback);
  playback = null;
  $('play').textContent = 'Play 15×';
}

function seek(seconds) {
  $('elapsed').value = seconds;
  $('position').textContent = Math.floor(seconds/60) + ':' +
    String(seconds%60).padStart(2, '0') + ' / 15:00';
  pinned = null;
  $('pause').textContent = 'Pause';
  refresh();
}

$('elapsed').onchange = () => {
  stopReplay();
  seek(Number($('elapsed').value));
};
$('play').onclick = () => {
  if (playback) return stopReplay();
  if (Number($('elapsed').value) === 900) seek(0);
  pinned = null;
  $('pause').textContent = 'Pause';
  $('play').textContent = 'Stop';
  playback = setInterval(() => {
    if (pending) return;
    const next = Math.min(900, Number($('elapsed').value) + 15);
    seek(next);
    if (next === 900) stopReplay();
  }, 1000);
};

if (new URLSearchParams(location.search).get('source') === 'demo') $('source').value = 'demo';
$('simulation').hidden = $('source').value !== 'demo';
refresh();
setInterval(() => {
  if (!pending && pinned === null && $('source').value === 'live' && !document.hidden) refresh();
}, 3000);
