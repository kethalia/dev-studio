const byId = id => document.getElementById(id);
let data = { repos: [], failures: [] };
let busy = false;
let toolsLoaded = false;
const selected = new Set();

function cell(row, value, className = '') {
  const element = row.insertCell();
  element.textContent = value;
  element.className = className;
  return element;
}

function statusText(repo) {
  const labels = [];
  if (repo.behind) labels.push(repo.behind + ' behind');
  if (repo.ahead) labels.push(repo.ahead + ' ahead');
  if (repo.dirty) labels.push('Local changes');
  if (repo.inProgress) labels.push('Git operation in progress');
  if (!repo.upstream) labels.push('No upstream');
  else if (!repo.trackingAvailable) labels.push('Upstream unavailable');
  return labels.join(' · ') || 'Up to date';
}

function render() {
  const query = byId('search').value.toLowerCase().trim();
  const visible = data.repos.filter(repo => (repo.name + ' ' + repo.branch).toLowerCase().includes(query));
  const rows = byId('repos');
  rows.replaceChildren();
  byId('summary').textContent = data.repos.length + ' repositories · ' +
    data.repos.filter(repo => repo.behind).length + ' with incoming commits' +
    (data.failures.length ? ' · ' + data.failures.length + ' locations could not be read' : '');
  if (data.root) byId('location').title = data.root;
  for (const repo of visible) {
    const row = rows.insertRow();
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = selected.has(repo.directory);
    check.setAttribute('aria-label', 'Select ' + repo.name);
    check.onchange = () => {
      if (check.checked) selected.add(repo.directory);
      else selected.delete(repo.directory);
      render();
    };
    cell(row, '').append(check);
    const name = document.createElement('strong');
    const branch = document.createElement('small');
    name.textContent = repo.name;
    branch.textContent = repo.branch === '(detached)' ? 'Detached HEAD' : repo.branch;
    cell(row, '').append(name, branch);
    cell(row, statusText(repo), repo.behind ? 'state incoming' : 'state');
    cell(row, repo.lastCheck ? new Date(repo.lastCheck).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
    const watch = document.createElement('input');
    watch.type = 'checkbox';
    watch.checked = repo.subscribed;
    watch.disabled = busy || !repo.remote;
    watch.setAttribute('aria-label', 'Watch ' + repo.name);
    watch.onchange = () => void run(() => window.studio.subscribe(repo.directory, watch.checked));
    cell(row, '').append(watch);
  }
  if (!visible.length) {
    cell(rows.insertRow(), query ? 'No repositories match your filter.' : 'Clone a GitLab project or put an existing clone in ~/Projects.').colSpan = 5;
  }
  const all = byId('select-all');
  all.checked = visible.length > 0 && visible.every(repo => selected.has(repo.directory));
  all.indeterminate = !all.checked && visible.some(repo => selected.has(repo.directory));
  all.disabled = !visible.length;
  all.onchange = () => {
    for (const repo of visible) {
      if (all.checked) selected.add(repo.directory);
      else selected.delete(repo.directory);
    }
    render();
  };
  for (const [id, label] of [['fetch', 'Fetch'], ['pull', 'Pull']]) {
    const button = byId(id);
    button.disabled = busy || !data.repos.length;
    button.textContent = label + (selected.size ? ' selected (' + selected.size + ')' : ' all');
  }
  byId('refresh').disabled = busy;
  byId('clone-form').querySelector('button').disabled = busy;
}

function setSnapshot(snapshot) {
  data = snapshot;
  const known = new Set(data.repos.map(repo => repo.directory));
  for (const directory of selected) if (!known.has(directory)) selected.delete(directory);
  render();
}

async function run(action, pending = '') {
  if (busy) return;
  busy = true;
  byId('message').textContent = pending;
  render();
  try {
    await action();
    if (byId('message').textContent === pending) byId('message').textContent = '';
  } catch (error) {
    byId('message').textContent = error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  } finally {
    busy = false;
    render();
  }
}

async function loadTools() {
  byId('detect').disabled = true;
  byId('tool-message').textContent = 'Checking local tools…';
  try {
    const tools = await window.studio.inventory();
    const rows = byId('tool-list');
    rows.replaceChildren();
    for (const tool of tools) {
      const row = rows.insertRow();
      cell(row, tool.name);
      cell(row, tool.installed === null ? 'Check failed' : tool.installed ? 'Installed' : 'Not detected', 'state');
      cell(row, [tool.version, tool.location].filter(Boolean).join(' · ') || '—');
    }
    toolsLoaded = true;
    byId('tool-message').textContent = '';
  } catch {
    byId('tool-message').textContent = 'Could not check installed tools.';
  } finally {
    byId('detect').disabled = false;
  }
}

for (const button of document.querySelectorAll('nav button')) {
  button.onclick = () => {
    for (const item of document.querySelectorAll('nav button')) {
      const active = item === button;
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
      byId(item.dataset.page).hidden = !active;
    }
    if (button.dataset.page === 'tools' && !toolsLoaded && !byId('detect').disabled) void loadTools();
  };
}
byId('detect').onclick = () => void loadTools();
byId('search').oninput = render;
byId('refresh').onclick = () => void run(async () => setSnapshot(await window.studio.scan()), 'Rescanning…');
byId('clone-form').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    setSnapshot(await window.studio.clone(byId('clone-url').value));
    byId('clone-url').value = '';
  }, 'Cloning…');
};
for (const operation of ['fetch', 'pull']) {
  byId(operation).onclick = () => void run(async () => {
    const directories = selected.size ? [...selected] : data.repos.map(repo => repo.directory);
    const results = await window.studio.operate(operation, directories);
    byId('message').textContent = results.map(result =>
      (data.repos.find(repo => repo.directory === result.directory)?.name ?? result.directory) + ' — ' + result.message
    ).join('\n');
  }, operation === 'fetch' ? 'Fetching…' : 'Pulling eligible repositories…');
}
window.studio.onChange(setSnapshot);
void run(async () => setSnapshot(await window.studio.scan()), 'Scanning…');
