(() => {
  const ui = byId;
  const api = window.studio;
  let softwareState;
  let projectState = data;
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
    if (item.id === 'node') {
      actions.append(actionButton('Choose version', () => document.querySelector('[data-page="node"]').click()));
    } else {
      const managed = item.manager === 'npm' || item.manager === 'formula' || item.manager === 'cask' || item.manager === 'nvm-git';
      const action = actionButton(managed ? 'Manage version' : 'Find versions', () => void selectVersion(item, output));
      action.disabled = busy;
      actions.append(action);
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
      ui('search').value = repo.name;
      ui('search').dispatchEvent(new Event('input'));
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
    const confirm = ui('version-confirm');
    const explanation = ui('version-help');
    const message = ui('version-message');
    const userManaged = item.manager === 'npm' || item.manager === 'nvm-git';
    const brew = item.manager === 'formula' || item.manager === 'cask';
    ui('version-title').textContent = item.name + ' versions';
    explanation.textContent = item.version ? 'Installed: ' + item.version : 'No installed version found.';
    select.replaceChildren();
    select.hidden = false;
    select.disabled = true;
    ui('version-label').hidden = false;
    confirm.hidden = false;
    confirm.disabled = true;
    confirm.textContent = 'Choose a version';
    message.textContent = userManaged || brew ? (brew ? 'Homebrew can upgrade to its current release. For older versions, see the publisher’s releases.' :
      'Choose a published version to upgrade or downgrade this installation.') :
      'Use the publisher’s installer to choose a version for this Mac.';
    ui('version-source').onclick = () => void openLink(item.url, message);
    ui('version-form').onsubmit = event => event.preventDefault();
    dialog.showModal();
    const actions = new Map();
    function addOption(label, action) {
      const key = String(actions.size);
      actions.set(key, action);
      const option = element('option', label);
      option.value = key;
      select.append(option);
    }
    const addDownloadOptions = downloads => {
      for (const { version, url } of downloads) {
        addOption(version + ' (publisher)', { url });
      }
    };
    if (brew) addOption(item.latest || 'Latest from Homebrew', { install: 'latest' });
    const updateButton = () => {
      const selection = actions.get(select.value);
      confirm.disabled = !selection || busy;
      select.disabled = !actions.size || busy;
      confirm.textContent = selection?.url ? 'Open selected release' : brew ? 'Upgrade' : 'Use this version';
    };
    select.onchange = updateButton;
    const [available, downloads] = await Promise.all([
      userManaged ? api.software.versions(item.id).catch(() => []) : [],
      userManaged ? [] : api.software.downloads(item.id).catch(() => [])
    ]);
    if (!dialog.open || request !== versionRequest) return;
    for (const version of available) addOption(version, { install: version });
    addDownloadOptions(downloads);
    if (!actions.size) message.textContent = 'Version history is unavailable here. Open the publisher’s releases for more options.';
    updateButton();
    ui('version-form').onsubmit = async event => {
      event.preventDefault();
      const selection = actions.get(select.value);
      if (busy || confirm.disabled || !selection) return;
      if (selection.url) {
        await openLink(selection.url, message);
        return;
      }
      busy = true;
      ui('version-close').disabled = true;
      updateButton();
      message.textContent = 'Changing ' + item.name + '…';
      try {
        const updated = await api.software.change(item.id, selection.install);
        dialog.close();
        output.textContent = item.name + ' version change completed.';
        renderSoftware(updated);
      } catch (error) {
        message.textContent = errorMessage(error);
      } finally {
        busy = false;
        ui('version-close').disabled = false;
        updateButton();
        if (softwareState) renderSoftware(softwareState);
      }
    };
  }

  ui('version-close').onclick = () => ui('version-dialog').close();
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
