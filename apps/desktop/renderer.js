const byId = id => document.getElementById(id);
let data = { repos: [], failures: [] };
let busy = false;
let loaded = false;
const selected = new Set();

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function actionButton(label, action, className = '') {
  const button = element('button', label, className);
  button.type = 'button';
  button.onclick = action;
  return button;
}

function errorMessage(error) {
  return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function showPage(name) {
  for (const item of document.querySelectorAll('nav button')) {
    const active = item.dataset.page === name;
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
    byId(item.dataset.page).hidden = !active;
  }
}

function statusText(repo) {
  if (repo.inProgress) return 'Another change is in progress';
  if (repo.ahead && repo.behind) return 'Changes on both sides';
  if (repo.dirty && repo.behind) return 'Save local edits before downloading';
  if (repo.dirty) return 'Local edits';
  if (repo.behind) return repo.behind + (repo.behind === 1 ? ' new change' : ' new changes');
  if (repo.ahead) return repo.ahead + ' local ' + (repo.ahead === 1 ? 'change' : 'changes') + ' to share';
  if (repo.checkFailed) return 'Could not check online';
  if (!repo.upstream) return 'No online branch linked';
  if (!repo.trackingAvailable) return 'Online branch unavailable';
  return 'Up to date';
}

function needsAttention(repo) {
  return repo.behind || repo.ahead || repo.dirty || repo.inProgress || repo.checkFailed || !repo.trackingAvailable;
}

function projectRow(repo) {
  const row = element('div', '', 'project-row');
  row.classList.toggle('selected', selected.has(repo.directory));
  const parts = repo.name.split('/');
  const title = parts.pop();
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = selected.has(repo.directory);
  check.setAttribute('aria-label', 'Select ' + repo.name);
  check.onchange = () => {
    if (check.checked) selected.add(repo.directory);
    else selected.delete(repo.directory);
    render();
  };
  const identity = element('div');
  identity.append(element('strong', title), element('small', [parts.join('/'),
    repo.branch === '(detached)' ? 'No branch selected' : repo.branch].filter(Boolean).join(' / ')));

  const status = element('div', '', 'project-status');
  status.classList.toggle('attention', Boolean(needsAttention(repo)));
  status.append(element('span', statusText(repo)));
  if (repo.checkFailed && repo.behind) status.append(element('small', 'Latest online check failed'));

  const checkedAt = repo.lastCheck ? new Date(repo.lastCheck) : null;
  const last = element('small', checkedAt ? checkedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Never', 'project-check');
  last.title = checkedAt ? 'Last check: ' + checkedAt.toLocaleString() : 'No successful online check yet';

  const watch = document.createElement('input');
  watch.type = 'checkbox';
  watch.checked = repo.subscribed;
  watch.disabled = busy || !repo.remote;
  watch.className = 'project-watch';
  watch.setAttribute('aria-label', 'Notify me about ' + repo.name);
  watch.title = repo.remote ? 'Check for new online changes while Dev Studio runs' : 'Link an online branch to use notifications';
  watch.onchange = () => {
    const enabled = watch.checked;
    void run(() => window.studio.subscribe(repo.directory, enabled), 'Saving notification preference…');
  };
  row.append(check, identity, status, last, watch);
  return row;
}

function render() {
  const query = byId('search').value.toLowerCase().trim();
  const visible = data.repos.filter(repo => (repo.name + ' ' + repo.branch).toLowerCase().includes(query));
  const rows = byId('repos');
  const focused = rows.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
  rows.replaceChildren();
  byId('incoming-count').textContent = loaded ? data.repos.filter(repo => repo.behind).length : '—';
  byId('watch-count').textContent = loaded ? data.repos.filter(repo => repo.subscribed).length : '—';
  byId('repo-count').textContent = loaded ? data.repos.length : '—';
  if (data.root) byId('location').title = data.root;
  for (const [title, projects] of [
    ['Needs attention', visible.filter(needsAttention)],
    ['Up to date', visible.filter(repo => !needsAttention(repo))]
  ]) {
    if (!projects.length) continue;
    const group = element('section', '', 'project-group');
    group.append(element('h2', title), ...projects.map(projectRow));
    rows.append(group);
  }
  if (!visible.length) {
    const empty = !loaded ? 'Looking for projects…' : query ? 'No projects match your search.' :
      'Add a project from GitLab, or move an existing project into ~/Projects.';
    rows.append(element('p', empty, 'empty'));
  }
  if (data.failures.length) rows.append(element('p', 'Could not read ' + data.failures.length + ' project locations.', 'empty'));
  if (focused) [...rows.querySelectorAll('input')].find(input => input.getAttribute('aria-label') === focused)?.focus();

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
  for (const [id, allLabel, selectedLabel] of [
    ['fetch', 'Check all projects', 'Check selected projects'],
    ['pull', 'Download all changes', 'Download selected changes']
  ]) {
    const button = byId(id);
    button.disabled = busy || (!selected.size && !data.repos.length);
    byId(id + '-label').textContent = selected.size ? selectedLabel + ' (' + selected.size + ')' : allLabel;
  }
  byId('refresh').disabled = busy;
  byId('clone-open').disabled = busy;
  byId('clone-form').querySelector('[type=submit]').disabled = busy;
  byId('clone-close').disabled = busy;
  byId('clone-dismiss').disabled = busy;
}

function setSnapshot(snapshot) {
  data = snapshot;
  loaded = true;
  const known = new Set(data.repos.map(repo => repo.directory));
  for (const directory of selected) if (!known.has(directory)) selected.delete(directory);
  render();
  document.dispatchEvent(new CustomEvent('projects:status', { detail: snapshot }));
}

async function run(action, pending = '', output = byId('message')) {
  if (busy) return;
  busy = true;
  output.textContent = pending;
  render();
  try {
    await action();
    if (output.textContent === pending) output.textContent = '';
  } catch (error) {
    output.textContent = errorMessage(error);
  } finally {
    busy = false;
    render();
  }
}

for (const button of document.querySelectorAll('nav button')) {
  button.onclick = () => showPage(button.dataset.page);
}
byId('search').oninput = render;
byId('refresh').onclick = () => void run(async () => setSnapshot(await window.studio.scan()), 'Looking for projects…');
const cloneDialog = byId('clone-dialog');
byId('clone-open').onclick = () => {
  byId('clone-error').textContent = '';
  cloneDialog.showModal();
};
byId('clone-close').onclick = byId('clone-dismiss').onclick = () => cloneDialog.close();
cloneDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
byId('clone-form').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    setSnapshot(await window.studio.clone(byId('clone-url').value));
    byId('clone-url').value = '';
    cloneDialog.close();
    byId('message').textContent = 'Project added.';
  }, 'Adding the project…', byId('clone-error'));
};
const operationResult = {
  Fetched: 'Checked online',
  Pulled: 'Downloaded changes',
  'No incoming commits': 'Already up to date',
  'No remote tracking branch': 'No online branch linked',
  'Local changes or Git operation in progress': 'Skipped because this project has local edits or another operation is running',
  'Branch has diverged': 'Skipped because there are changes on both sides',
  'Upstream unavailable': 'The online branch is unavailable'
};
for (const operation of ['fetch', 'pull']) {
  byId(operation).onclick = () => void run(async () => {
    const directories = selected.size ? [...selected] : data.repos.map(repo => repo.directory);
    const results = await window.studio.operate(operation, directories);
    byId('message').textContent = results.map(result => {
      const title = data.repos.find(repo => repo.directory === result.directory)?.name ?? result.directory;
      return title + ': ' + (operationResult[result.message] ?? 'Could not complete the request. Check the connection and GitLab access.');
    }).join('\n');
  }, operation === 'fetch' ? 'Checking GitLab…' : 'Downloading changes…');
}
window.studio.onChange(setSnapshot);
void run(async () => setSnapshot(await window.studio.scan()), 'Looking for projects…');
