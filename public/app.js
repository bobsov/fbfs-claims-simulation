/* Shared helpers for the FBFS claims simulation UI. */
const API = '/api/v1';
const H = () => ({ 'X-FBFS-API-Key': window.FBFS_API_KEY, 'X-Change-Source': 'UI', 'Content-Type': 'application/json' });

async function api(path, opts = {}) {
  const res = await fetch(API + path, { ...opts, headers: H() });
  const body = await res.json();
  if (!res.ok) throw new Error(body.errorMessage || res.statusText);
  return body;
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function toast(msg, isErr) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, 3500);
}

function renderChrome(active, crumbs) {
  const claim = new URLSearchParams(location.search).get('claim') || localStorage.getItem('fbfs.lastClaim') || '';
  document.getElementById('chrome').innerHTML = `
    <header class="top">
      <a class="logo" href="/index.html" title="Bumblebee - Solvrays Demo Platform"><img src="/bumblebee-logo.png" alt="Bumblebee - Solvrays Demo Platform" style="height:44px;display:block"></a>
      <div class="app-pill">Claims</div>
      <button class="btn secondary" type="button" id="demoResetBtn" style="margin-left:auto" title="Restore the seeded claims and clear all file notes, tasks and notifications">&#8635; Reset Demo</button>
    </header>
    <nav class="main">
      <a href="/index.html" class="${active === 'home' ? 'active' : ''}">Home</a>
      <a href="/claim.html${claim ? '?claim=' + encodeURIComponent(claim) : ''}" class="${active === 'claim' ? 'active' : ''}">Claim &#9662;</a>
      <a href="/tasks.html" class="${active === 'tasks' ? 'active' : ''}">Tasks &#9662;</a>
      <a href="/filenet.html" class="${active === 'filenet' ? 'active' : ''}">FileNet</a>
      <a href="/index.html#utilities">Utilities &#9662;</a>
    </nav>
    <div class="bar"></div>
    <div class="crumbs">${crumbs}</div>`;
  document.getElementById('demoResetBtn').addEventListener('click', resetDemo);
}

async function resetDemo() {
  if (!confirm('Reset the demo? This restores the 5 seeded claims and clears all file notes, tasks and notifications.')) return;
  try {
    await api('/admin/reset', { method: 'POST' });
    toast('Demo data reset');
    setTimeout(() => location.href = location.pathname.endsWith('tasks.html') ? '/tasks.html' : location.href, 600);
  } catch (err) { toast(err.message, true); }
}

const fmtTime = (iso) => new Date(iso).toLocaleString();
const sourceBadge = (s) => `<span class="badge ${s === 'API' ? 'api' : 'ui'}">${s === 'API' ? 'Solvrays API' : 'Screen'}</span>`;
const prioBadge = (p) => `<span class="badge ${String(p).toLowerCase()}">${esc(p)}</span>`;

/** Due cell: date, or exact time + SLA badge (red once breached) for tasks with an SLA in hours. */
function dueCell(t) {
  if (!t.dueAt) return esc(t.dueDate);
  const due = new Date(t.dueAt), late = t.status !== 'Completed' && Date.now() > due.getTime();
  const time = due.toLocaleString([], { month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' });
  return `${esc(time)} <span class="badge" style="background:${late ? '#c62828' : '#e65100'};color:#fff" title="Service level: ${t.slaHours} hours">${late ? 'SLA BREACHED' : `SLA ${t.slaHours}h`}</span>`;
}
