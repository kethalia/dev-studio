(() => {
  const ui = byId;
  const api = window.studio;
  let softwareState;
  let projectState = window.projectSnapshot ?? { repos: [] };
  let releaseState;
  let busy = false;
  let firstRead;
  let versionRequest = 0;

  function openLink(url, output) {
    return api.software.open(url).catch(error => { output.textContent = errorMessage(error); });
  }

  function softwareRow(item, output) {
    const row = element('div', '', 'software-row');
    const info = element('div');
    info.append(element('strong', item.name), element('small', item.about));
    const status = element('div');
    status.append(element('span', item.installed === null ? 'Could not detect' :
      item.installed ? (item.version || 'Installed') : 'Not detected'));
    if (item.updateState === 'available') status.append(element('small', 'Update: ' + item.latest, 'update-available'));
    if (item.updateState === 'unknown') status.append(element('small', 'Could not check for updates'));
    if (item.location) status.title = item.location;

    const actions = element('div', '', 'controls');
    if (item.id === 'node' && (!item.manager || item.manager === 'node')) {
      actions.append(actionButton('Choose version', () => document.querySelector('[data-page="node"]').click()));
    } else if (item.manager) {
      const action = actionButton(item.installed ? 'Manage version' : 'Install', () => void selectVersion(item, output));
      action.disabled = busy;
      actions.append(action);
    } else {
      actions.append(element('small', 'Installer not supported'));
    }
    row.append(info, status, actions);
    return row;
  }

  function updateRow(label, detail, action, callback) {
    const row = element('div', '', 'update-line');
    const text = element('div');
    text.append(element('strong', label), element('p', detail));
    row.append(text);
    if (callback) row.append(actionButton(action, callback));
    return row;
  }

  function renderUpdates() {
    const projects = projectState.repos.filter(repo => repo.behind || repo.checkFailed);
    const software = softwareState?.items.filter(item => item.updateState === 'available') ?? [];
    const count = projects.filter(repo => repo.behind).length + software.length + Number(releaseState?.state === 'available');
    ui('update-count').hidden = !count;
    ui('update-count').textContent = count;
    const projectRows = projects.map(repo => updateRow(repo.name, repo.checkFailed ? 'The last online check failed.' :
      repo.behind + (repo.behind === 1 ? ' change to review.' : ' changes to review.'),
    'View project', () => {
      document.querySelector('[data-page="repositories"]').click();
      document.dispatchEvent(new CustomEvent('projects:filter', { detail: repo.name }));
    }));
    ui('repo-updates').replaceChildren(...projectRows);
    if (!projects.length) ui('repo-updates').append(element('p', 'No new project changes found.'));
    ui('software-updates').replaceChildren(...software.map(item => updateRow(item.name,
      'Version ' + item.latest + ' is available.', 'See versions', () => {
        document.querySelector('[data-page="' + (item.category === 'app' ? 'apps' : 'tools') + '"]').click();
      })));
    if (!software.length) {
      const unknown = softwareState?.items.some(item => item.updateState === 'unknown');
      const status = !softwareState?.checkedAt ? 'Updates haven’t been checked yet.' :
        unknown ? 'No confirmed updates. Some sources couldn’t be checked.' : 'Your detected tools and apps are up to date.';
      ui('software-updates').append(element('p', status));
    }
  }

  function renderSoftware(snapshot) {
    if (!softwareState?.checkedAt || snapshot.checkedAt) softwareState = snapshot;
    const items = softwareState.items;
    ui('tool-list').replaceChildren(...items.filter(item => item.category === 'tool').map(item => softwareRow(item, ui('tool-message'))));
    ui('app-list').replaceChildren(...items.filter(item => item.category === 'app').map(item => softwareRow(item, ui('app-message'))));
    renderUpdates();
  }

  function readSoftware() {
    firstRead ??= api.software.read().then(renderSoftware).catch(error => {
      for (const id of ['tool-message', 'app-message', 'updates-status']) ui(id).textContent = errorMessage(error);
      firstRead = undefined;
    });
    return firstRead;
  }

  function renderRelease(state) {
    releaseState = state;
    ui('update-version').textContent = 'Installed version ' + state.installed;
    if (document.activeElement !== ui('update-url')) ui('update-url').value = state.feed;
    ui('update-download').hidden = state.state !== 'available';
    const status = {
      disabled: 'Add a release feed to check for Dev Studio updates.',
      checking: 'Checking for an update…',
      current: 'Dev Studio is up to date.',
      available: 'Version ' + state.version + ' is available.',
      error: state.message
    };
    ui('update-message').textContent = (status[state.state] || '') +
      (state.checkedAt ? ' Checked ' + new Date(state.checkedAt).toLocaleString() + '.' : '');
    renderUpdates();
  }

  async function check(output, includeProjects = false) {
    if (busy) return;
    busy = true;
    ui('detect').disabled = ui('app-detect').disabled = ui('update-check').disabled = true;
    output.textContent = 'Checking for updates…';
    try {
      const tasks = [api.software.check().then(renderSoftware)];
      if (includeProjects) {
        tasks.push(api.updates.check().then(state => { renderRelease(state); return state.state === 'error'; }));
        const projects = projectState.repos.filter(repo => repo.remote).map(repo => repo.directory);
        if (projects.length) tasks.push(api.operate('fetch', projects).then(results => results.some(result => result.state === 'error')));
      }
      const result = await Promise.allSettled(tasks);
      if (result.some(entry => entry.status === 'rejected' || entry.value === true)) output.textContent = 'Some updates could not be checked. Try again in a moment.';
      else output.textContent = 'Update check finished.';
    } finally {
      busy = false;
      ui('detect').disabled = ui('app-detect').disabled = ui('update-check').disabled = false;
      if (softwareState) renderSoftware(softwareState);
    }
  }

  async function selectVersion(item, output) {
    if (busy) return;
    const request = ++versionRequest;
    const dialog = ui('version-dialog');
    const select = ui('version-choice');
    const search = ui('version-search');
    const confirm = ui('version-confirm');
    const message = ui('version-message');
    const brew = item.manager === 'formula' || item.manager === 'brew-alternative';
    const app = item.manager === 'desktop-app';
    ui('version-title').textContent = item.name + ' versions';
    ui('version-help').textContent = item.version ? 'Installed: ' + item.version : 'No installed version found.';
    select.replaceChildren();
    search.value = '';
    search.disabled = true;
    search.oninput = null;
    select.disabled = true;
    confirm.disabled = true;
    confirm.textContent = 'Change version';
    message.textContent = 'Loading available versions…';
    ui('version-form').onsubmit = event => event.preventDefault();
    dialog.showModal();

    const available = await api.software.versions(item.id, item.manager).catch(() => []);
    if (!dialog.open || request !== versionRequest) return;
    const values = brew ? ['latest', ...available] : available;
    const installed = item.version?.match(/\d+\.\d+(?:\.\d+)?/)?.[0];
    const label = version => version === 'latest' ? 'Latest available from Homebrew' : version;
    const installerNote = !values.length ? 'No versions could be loaded. Check your internet connection and try again.' :
      app ? 'Quit the app before changing versions. Dev Studio keeps a backup of the current app.' :
      brew ? 'Older releases can take longer to install and may not build on this Mac.' :
      item.manager === 'corepack' ? 'Changes the default Yarn version. Projects can still choose their own version.' :
      'Dev Studio uses the tool’s existing installer to change versions.';
    function filterVersions(preferred) {
      const query = search.value.toLowerCase().trim();
      const matches = values.filter(version => label(version).toLowerCase().includes(query));
      select.replaceChildren(...matches.map(version => {
        const option = element('option', label(version));
        option.value = version;
        return option;
      }));
      if (preferred && matches.includes(preferred)) select.value = preferred;
      message.textContent = matches.length || !values.length ? installerNote : 'No versions match your search.';
      updateButton();
    }

    function updateButton() {
      const selected = select.value;
      confirm.disabled = !selected || selected === installed || busy;
      select.disabled = !select.options.length || busy;
      search.disabled = !values.length || busy;
      if (!item.installed) confirm.textContent = 'Install';
      else if (selected === installed) confirm.textContent = 'Installed';
      else if (selected === 'latest') confirm.textContent = 'Upgrade';
      else if (installed) {
        const direction = selected.localeCompare(installed, 'en', { numeric: true });
        confirm.textContent = direction < 0 ? 'Downgrade' : 'Upgrade';
      } else confirm.textContent = 'Change version';
    }
    select.onchange = updateButton;
    search.oninput = () => filterVersions(select.value);
    search.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (select.options.length) select.focus();
      }
    };
    filterVersions(installed);
    if (!search.disabled) search.focus();
    ui('version-form').onsubmit = async event => {
      event.preventDefault();
      if (busy || confirm.disabled || !select.value) return;
      busy = true;
      ui('version-close').disabled = ui('version-dismiss').disabled = true;
      updateButton();
      message.textContent = 'Changing ' + item.name + '…';
      try {
        const updated = await api.software.change(item.id, select.value);
        dialog.close();
        output.textContent = item.name + ' version change completed.' +
          (updated.change?.backup ? ' Backup: ' + updated.change.backup : '');
        renderSoftware(updated);
      } catch (error) {
        message.textContent = errorMessage(error);
      } finally {
        busy = false;
        ui('version-close').disabled = ui('version-dismiss').disabled = false;
        updateButton();
        if (softwareState) renderSoftware(softwareState);
      }
    };
  }


  ui('version-close').onclick = ui('version-dismiss').onclick = () => ui('version-dialog').close();
  ui('version-dialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  ui('detect').onclick = () => void check(ui('tool-message'));
  ui('app-detect').onclick = () => void check(ui('app-message'));
  ui('update-check').onclick = () => void check(ui('updates-status'), true);
  ui('update-form').onsubmit = async event => {
    event.preventDefault();
    const button = ui('update-form').querySelector('button');
    button.disabled = true;
    try {
      renderRelease(await api.updates.configure(ui('update-url').value.trim()));
    } catch (error) {
      ui('update-message').textContent = errorMessage(error);
    } finally {
      button.disabled = false;
    }
  };
  ui('update-download').onclick = () => void api.updates.download().catch(error => {
    ui('update-message').textContent = errorMessage(error);
  });
  document.addEventListener('projects:status', event => { projectState = event.detail; renderUpdates(); });
  api.software.onChange(renderSoftware);
  api.updates.onChange(renderRelease);
  void api.updates.read().then(renderRelease).catch(error => { ui('update-message').textContent = errorMessage(error); });
  for (const name of ['tools', 'apps', 'updates']) {
    document.querySelector('[data-page="' + name + '"]').addEventListener('click', () => void readSoftware());
  }
})();
