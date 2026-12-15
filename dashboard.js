'use strict';

const $ = id => document.getElementById(id);
const hosted = document.documentElement.dataset.build === 'demo';
const metrics = ['cpu', 'memory', 'disk', 'network'];
const tools = {
  cpu: {
    title: 'CPU', color: '#68e3ff', question: 'Laptop slowing down during a build?',
    intro: 'See whether the processor stays busy or just spikes for a moment.',
    meaning: 'A compiler can briefly use nearly all of a CPU. Check how long the high readings last before blaming the processor.',
    action: 'Run the build again with fewer parallel jobs. Compare the time above 85% and the build duration.',
    icon: 'M5 5H19V19H5Z M9 9H15V15H9Z M9 2V5M15 2V5M9 19V22M15 19V22M2 9H5M2 15H5M19 9H22M19 15H22'
  },
  memory: {
    title: 'Memory', color: '#bf9cff', question: 'Do browser tabs keep reloading?',
    intro: 'Check whether memory stays high while you switch between apps.',
    meaning: 'A video call, browser tabs and an editor can compete for RAM. Sustained usage during the slowdown is a clue. It cannot identify the responsible app.',
    action: 'Save your work, close an unused app and repeat the same task. On a Mac, check Memory Pressure in Activity Monitor alongside this chart.',
    icon: 'M2 6H22V17H2Z M6 10V13M10 10V13M14 10V13M18 10V13M5 17V20M9 17V20M15 17V20M19 17V20'
  },
  disk: {
    title: 'Disk', color: '#ffbd72', question: 'Update failing for lack of space?',
    intro: 'Check how much of your system drive is occupied before trying again.',
    meaning: 'An installer may need temporary room to unpack files. This chart measures space used on the root volume. It does not measure read or write speed.',
    action: 'Compare the free space reported by your operating system with the installer’s requirements. Review large downloads before moving files.',
    icon: 'M3 14L6 5H18L21 14V19H3Z M3 14H21M6 16.5H7M10 16.5H11'
  },
  network: {
    title: 'Network', color: '#55e5b4', question: 'Video call freezing during a backup?',
    intro: 'Look for bursts of network traffic at the time the call dropped.',
    meaning: 'Traffic includes incoming and outgoing data across interfaces. A burst can coincide with a cloud backup. This chart cannot measure latency, packet loss or Wi-Fi signal strength.',
    action: 'Pause a nonessential sync and compare the call quality. If traffic drops but the call still breaks up, check your connection separately.',
    icon: 'M7 20V4M2 9L7 4L12 9M17 4V20M12 15L17 20L22 15'
  },
  incidents: {
    title: 'Incident history', color: '#ff8eaf', question: 'Did the slowdown clear?',
    intro: 'Find out when sustained pressure began, how high it went and whether it ended.',
    meaning: 'Open means pressure has not yet cleared. Resolved means two readings fell below 75%. Interrupted means sampling stopped long enough to lose continuity.',
    action: 'Open a reading to see the affected resource. Match its timestamp with an activity you remember, such as starting an export.',
    icon: 'M4 8A9 9 0 1 1 3 14M4 3V8H9M12 7V12L16 14'
  },
  replay: {
    title: 'Outage replay', color: '#8cafff', question: 'Would a 99% spike trigger an alert?',
    intro: 'Replay a 15-minute incident in one minute and see which spikes matter.',
    meaning: 'A single CPU sample reaches 99% at 08:15 without opening an incident. At 13:48, three consecutive high samples confirm a new CPU incident.',
    action: 'Select Memory and jump to 03:51. Move to 05:30 to see the same incident resolve. These are elapsed times in a synthetic demonstration.',
    icon: 'M20 8A9 9 0 1 0 21 14M20 3V8H15M10 8L16 12L10 16Z'
  }
};

function renderHome() {
  $('tools').innerHTML = Object.entries(tools).map(([key, tool]) =>
    `<a class="tool" href="#${key}" style="--accent:${tool.color}">
      <div class="row"><span class="icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${tool.icon}"/></svg></span>
      <h3>${tool.title}</h3></div><b>${tool.question}</b><p>${tool.intro}</p>
      <div class="link">${key === 'incidents' ? 'Review incidents' : key === 'replay' ? 'Try the replay' : 'Check ' + tool.title.toLowerCase().replace('cpu','CPU')} <span>↗</span></div></a>`
  ).join('');
  // Phase-shifted ribbons keep the landing page decorative, separate from data charts.
  let art = '<defs><linearGradient id="spectrum"><stop stop-color="#67ecff" stop-opacity="0"/><stop offset=".34" stop-color="#44dfff"/><stop offset=".69" stop-color="#837aff"/><stop offset="1" stop-color="#e289ff"/></linearGradient></defs>';
  for (let i=0; i<52; i++) {
    const t=i/51;
    const d=`M0 ${188+70*t} C180 ${340-260*t},270 ${-180+350*t},410 ${143+88*t} S630 ${375-395*t},810 ${85+115*t}`;
    art+=`<path d="${d}" fill="none" stroke="url(#spectrum)" opacity="${.35+.55*t}" stroke-width="1.35"/>`;
  }
  $('wave').innerHTML=art;
}

const clock = ts => hosted ? new Date(ts*1000).toISOString().slice(11,19) :
  new Date(ts*1000).toLocaleTimeString([], {hour12:false});
const stamp = seconds => String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(seconds%60).padStart(2,'0');
function format(value) {
  if (value == null) return '—';
  if (metric !== 'network') return value.toFixed(1) + '%';
  return value >= 1024 ? (value / 1024).toFixed(1) + ' MiB/s' : value.toFixed(1) + ' KiB/s';
}

let route, metric, data, pending, playback, exportUrl;
let pinned = null;
let elapsed = 900;
let paused = false;
let source = !hosted && new URLSearchParams(location.search).get('source') === 'demo' ? 'demo' : 'live';
const demo = () => source === 'demo' || route === 'replay';

let collector = null;
function describeSource() {
  const label = collector ? collector.label + ' · ' + collector.system : 'Local collector';
  const liveInfo = collector?.enabled
    ? label + ' samples system totals every ' + collector.interval_seconds + ' seconds, even with this tab closed.'
    : 'The collector is unavailable or has not been verified.';
  if (hosted && !demo()) {
    $('originTitle').textContent='Device monitoring · Setup required';
    $('originNote').textContent='Run the collector on the computer you want to check. Only Replay uses practice readings.';
    $('sourceInfo').textContent='The site can time this tab directly. System counters require the local app.';
    $('note').textContent='Device data stays local';
    return;
  }
  $('originTitle').textContent = demo() ? 'Simulation · No real device' :
    (collector?.enabled ? 'Source · ' + label : 'Live source unverified');
  $('originNote').textContent = hosted
    ? 'These are sample numbers. This website does not read your laptop’s performance.'
    : demo() ? 'These readings are simulated. ' + liveInfo
    : 'Readings come from the computer running the Python server. ' + liveInfo;
  $('sourceInfo').textContent = hosted
    ? 'This demo replays 301 generated readings. Everyone sees the same scenario. To view your MacBook, start the local collector on it using the guide below.'
    : 'Opening this page does not select a device. The Python server uses psutil to read its own operating system. Switching views only changes what you see. ' +
      (demo() ? 'Return to Home and select Live collector for real readings.' : 'Replay always shows generated data.');
  $('note').textContent = hosted ? 'Simulation only · No device readings' :
    (demo() ? 'Demo view · Local collector separate' : 'Local measurements · Stored in SQLite');
}
$('why').onclick = () => {
  $('explanation').hidden = !$('explanation').hidden;
  $('why').setAttribute('aria-expanded', String(!$('explanation').hidden));
};
if (!hosted) {
  fetch('/api/collector', {cache:'no-store'})
    .then(response => response.ok ? response.json() : null)
    .then(info => { collector = info; describeSource(); })
    .catch(() => describeSource());
}

function replayWindow(minutes) {
  const trace = window.replayTrace;
  const last = trace[Math.floor(elapsed/3)];
  const end = last.ts;
  const start = end - minutes*60;
  const rows = trace.filter(r => r.ts >= start && r.ts <= end);
  const summary = {}, series = {};
  for (const key of metrics) {
    const values = rows.map(row => row[key]).sort((a,b)=>a-b);
    summary[key] = {current:last[key], peak:values.at(-1), p95:values[Math.ceil(values.length*.95)-1]};
    series[key] = rows.map(row=>[row.ts,row[key]]);
  }
  const fields = metric ? [metric] : metrics;
  const csv = [['ts',...fields].join(','), ...rows.map(r=>[r.ts,...fields.map(k=>r[k])].join(','))];
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = URL.createObjectURL(new Blob([csv.join('\n')], {type:'text/csv'}));
  $('download').href=exportUrl;
  $('download').download='infrawatch-'+(metric || 'window')+'.csv';
  return {end, start, last:end, count:rows.length, summary, series, trigger:85,
    incidents:last.events.filter(event=>event.ended === null || event.ended>=start)};
}

function chart() {
  if (!data || !metric) return;
  const points = data.series[metric];
  const samples = points.filter(Boolean);
  const stats = data.summary[metric];
  const width = Math.max(270, Math.round($('graph').clientWidth - 50));
  const height = width < 500 ? 210 : 265;
  const max = metric==='network' ? Math.max(1,Math.ceil(stats?.peak || 0)) : 100;
  const x = ts => 53 + (width-81)*(ts-data.start)/(data.end-data.start);
  const y = value => 12 + (height-52)*(1-value/max);
  const color = tools[metric].color;
  const label = (a,b,s,anchor) => `<text x="${a}" y="${b}" fill="#afbfda" font-size="12" text-anchor="${anchor}">${s}</text>`;
  let svg = '';
  for (let i=0;i<=4;i++) {
    const v = max*i/4;
    svg += `<path d="M53 ${y(v)} H${width-28}" stroke="#293956"/>`;
    svg += label(46,y(v)+4,metric==='network'?Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(v):v+'%','end');
    if (width>490 || i%2===0) {
      const ts = data.start + Math.round((data.end-data.start)*i/4);
      svg += label(x(ts),height-14,clock(ts).slice(0,5),'middle');
    }
  }
  if (metric!=='network') svg+=`<path d="M53 ${y(data.trigger)} H${width-28}" stroke="#ff906e" stroke-dasharray="5 5"/>`;
  let move=true, path='';
  for (const point of points) {
    if (!point) { move=true; continue; }
    path+=(move?'M':'L')+x(point[0]).toFixed(2)+' '+y(point[1]).toFixed(2);
    move=false;
  }
  svg+=`<path d="${path}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"/>`;
  $('inspect').hidden=!samples.length;
  if (samples.length) {
    const i = pinned===null ? samples.length-1 : samples.reduce((best,p,j)=>
      Math.abs(p[0]-pinned)<Math.abs(samples[best][0]-pinned)?j:best,0);
    const [ts,value]=samples[i];
    $('cursor').max=samples.length-1;
    $('cursor').value=i;
    $('reading').textContent=clock(ts)+' · '+format(value);
    svg+=`<path d="M${x(ts)} 12V${height-40}" stroke="#8295b4" stroke-dasharray="3 5"/><circle cx="${x(ts)}" cy="${y(value)}" r="5" fill="${color}" stroke="#fff"/>`;
  }
  $('chart').setAttribute('viewBox',`0 0 ${width} ${height}`);
  $('chart').setAttribute('aria-label',tools[metric].title+' trend. Peak '+format(stats?.peak));
  $('chart').innerHTML=svg;
}

function draw() {
  $('status').textContent = data.stale ? 'No recent readings. Check the local collector.' :
    (paused?'Paused · ':'') + (demo()?'Simulated data':'Live host') + ' · ' + data.count +
    (data.count===1?' reading':' readings') + (data.last?' · '+clock(data.last):'');
  if (metric) {
    const stats=data.summary[metric];
    $('numbers').innerHTML=[['Latest',stats?.current],['Peak',stats?.peak],['95th percentile',stats?.p95]]
      .map(([title,value])=>`<div><span>${title}</span><b>${format(value)}</b></div>`).join('');
    $('chartTitle').textContent=tools[metric].title + (metric==='network'?' traffic':' usage');
    $('legend').textContent=metric==='network'?'Combined traffic · KiB/s':'Dashed line · 85% threshold';
    chart();
  }
  const events = data.incidents.filter(e=>!metric || e.metric===metric);
  $('eventPanel').hidden=metric==='network';
  $('eventTitle').textContent=metric?tools[metric].title+' incidents':'All incidents';
  $('count').textContent=events.filter(e=>!e.ended).length+' open';
  $('events').innerHTML=events.map(e=>{
    const seconds=(e.ended??data.last)-e.started;
    return `<div class="event"><strong class="${e.state}">${tools[e.metric].title} · ${e.state}</strong>
      <span>Started ${clock(e.started)}</span><span>${Math.floor(seconds/60)}m ${seconds%60}s</span>
      <span>Peak ${e.peak.toFixed(1)}%</span><button data-id="${e.id}">Inspect →</button></div>`;
  }).join('') || '<p>'+(data.count?'No sustained pressure in this window.':'Waiting for data.')+'</p>';
  for (const button of $('events').querySelectorAll('button')) {
    button.onclick=()=>{
      const event=events.find(e=>e.id===Number(button.dataset.id));
      if (!metric) location.hash=event.metric+'?at='+event.started;
      else { freeze(event.started); $('graph').scrollIntoView({block:'center'}); }
    };
  }
}

function cancel() {
  pending?.abort();
  pending=null;
  clearInterval(playback);
  playback=null;
  $('play').textContent='Play 15×';
}

async function refresh() {
  if (route==='home' || (hosted && !demo())) return;
  const minutes=Number($('minutes').value);
  if (hosted) {
    if (!Array.isArray(window.replayTrace)) {
      $('status').textContent='Simulation unavailable. Reload the page to retry.';
      return;
    }
    data=replayWindow(minutes);
    draw();
    return;
  }
  const request=new AbortController();
  pending?.abort();
  pending=request;
  const timeout=setTimeout(()=>request.abort(),8000);
  const query=new URLSearchParams({source:demo()?'demo':'live',minutes,elapsed});
  if (metric) query.set('metric',metric);
  try {
    const response=await fetch('/api/window?'+query,{signal:request.signal,cache:'no-store'});
    if (!response.ok) throw Error(response.status);
    const next=await response.json();
    if (request!==pending) return;
    data=next;
    $('download').href='/api/export.csv?'+query;
    draw();
  } catch {
    if (request===pending) $('status').textContent='Update failed. Check the server and retry.';
  } finally {
    clearTimeout(timeout);
    if (request===pending) pending=null;
  }
}

function freeze(ts) {
  cancel();
  pinned=ts;
  paused=true;
  $('pause').textContent='Resume';
  $('status').textContent='Inspecting a snapshot · Select Latest to return.';
  chart();
}
function resume() {
  pinned=null;
  paused=false;
  $('pause').textContent='Pause';
  refresh();
}
function seek(t) {
  elapsed=t;
  $('elapsed').value=t;
  $('position').textContent=stamp(t)+' / 15:00';
  resume();
}
function configureMinutes() {
  const previous=Number($('minutes').value);
  $('minutes').replaceChildren();
  for (const [v,label] of [[5,'5 minutes'],[15,'15 minutes'],[60,'1 hour'],[360,'6 hours'],[1440,'24 hours']]) {
    if (!demo() || v<=15) $('minutes').add(new Option(label,v));
  }
  $('minutes').value=demo() && previous>15?15:previous;
}
function navigate() {
  cancel();
  const [name,params]=location.hash.slice(1).split('?');
  route=Object.hasOwn(tools,name)?name:'home';
  const query=new URLSearchParams(params);
  const at=Number(query.get('at'));
  const home=route==='home';
  const replay=route==='replay';
  metric=replay?'cpu':metrics.includes(route)?route:null;
  data=null;
  paused=at>0;
  pinned=paused?at:null;
  elapsed=900;
  $('mode').hidden=!hosted && !replay;
  $('mode').textContent=replay?'Demo data':'Setup';
  $('source').hidden=hosted || replay;
  $('source').value=source;
  describeSource();
  $('home').hidden=!home;
  const setup=hosted && !replay;
  $('setup').hidden=!setup;
  $('detail').hidden=home || setup;
  if (setup) {
    const title=home?'dashboard':tools[route].title;
    $('setupTitle').textContent=home?'Monitor your Mac':'Set up live monitoring · '+title;
    $('localLink').href='http://127.0.0.1:8765/#'+route;
    $('localLink').textContent='open live '+title+' ↗';
  }
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash==='#'+route) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  window.scrollTo(0,0);
  $('main').focus({preventScroll:true});
  document.title='InfraWatch · '+(home?'Home':tools[route].title);
  if (home || setup) { document.documentElement.style.removeProperty('--accent'); return; }
  const tool=tools[route];
  document.documentElement.style.setProperty('--accent',tool.color);
  $('title').textContent=tool.title+(metrics.includes(route)?' monitor':'');
  $('question').textContent=tool.question+' '+tool.intro;
  $('meaning').textContent=tool.meaning;
  $('action').textContent=tool.action;
  $('context').textContent=replay?'Guided simulation':metric?'Resource monitor':'Review';
  $('simulation').hidden=!replay;
  $('graph').hidden=!metric;
  $('pause').hidden=demo();
  $('pause').textContent=paused?'Resume':'Pause';
  $('help').textContent=(metric==='network'?'Traffic is measured over a short interval every three seconds. The scale shows KiB per second.':
    'Three consecutive readings at or above 85% open an incident. Two below 75% resolve it. Gaps longer than 12 seconds interrupt tracking.')+
    ' The 95th percentile is the value at or below which at least 95% of readings fall.';
  $('metric').value='cpu';
  $('elapsed').value=900;
  $('position').textContent='15:00 / 15:00';
  $('status').textContent='Loading readings…';
  $('download').removeAttribute('href');
  $('numbers').replaceChildren();
  for (const id of ['numbers','chart','events','eventTitle','count','chartTitle','legend']) $(id).replaceChildren();
  $('inspect').hidden=true;
  $('eventPanel').hidden=true;
  configureMinutes();
  refresh();
}

$('source').onchange=()=>{source=$('source').value; navigate();};
$('minutes').onchange=()=>{cancel();resume();};
$('cursor').oninput=()=>freeze(data.series[metric].filter(Boolean)[Number($('cursor').value)][0]);
$('latest').onclick=resume;
$('pause').onclick=()=>paused?resume():data && freeze(data.last);
$('elapsed').oninput=()=>{cancel();seek(Number($('elapsed').value));};
$('reset').onclick=()=>{cancel();seek(900);};
$('play').onclick=()=>{
  if (playback) return cancel();
  seek(elapsed===900?0:elapsed);
  $('play').textContent='Stop';
  playback=setInterval(()=>{
    if (pending) return;
    seek(Math.min(900,elapsed+15));
    if (elapsed===900) cancel();
  },1000);
};
for (const key of metrics) $('metric').add(new Option(tools[key].title,key));
$('metric').onchange=()=>{
  metric=$('metric').value;
  data=null;
  resume();
};
for (const [seconds,key,label] of [[231,'memory','Memory opens'],[330,'memory','Memory recovers'],[495,'cpu','Brief spike'],[828,'cpu','CPU opens']]) {
  const button=document.createElement('button');
  button.textContent=stamp(seconds)+' · '+label;
  button.onclick=()=>{
    cancel();
    metric=key;
    data=null;
    $('metric').value=key;
    seek(seconds);
  };
  $('simulation').append(button);
}
$('probe').onclick=()=>{
  $('probe').disabled=true;
  $('result').textContent='Measuring…';
  let last=performance.now(), start=last, worst=0;
  function finish(message) {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', interrupted);
    $('result').textContent=message;
    $('probe').disabled=false;
  }
  const interrupted=()=>finish('Visibility changed. Please retry.');
  const timer=setInterval(()=>{
    const now=performance.now();
    worst=Math.max(worst,now-last-50);
    last=now;
    if (now-start>=5000) finish('Longest delay beyond 50 ms · '+worst.toFixed(1)+' ms');
  },50);
  document.addEventListener('visibilitychange',interrupted);
};
window.addEventListener('hashchange',navigate);
window.addEventListener('resize',chart);
renderHome();
navigate();
setInterval(()=>{
  if (!pending && !paused && !demo() && !document.hidden && route!=='home') refresh();
},3000);
