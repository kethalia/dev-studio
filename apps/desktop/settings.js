(() => {
  const ui = id => document.getElementById(id);
  const api = window.studio;
  let nvmState;
  let nvmBusy = false;
  let shellState;
  let shellBusy = false;
  let latestUpdate;
  let updateBusy = false;

  function message(error) {
    return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }

  function button(label, action) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.onclick = action;
    return element;
  }

  function fillVersions() {
    ui('nvm-controls').hidden = !nvmState?.available;
    if (!nvmState?.available) return;
    ui('nvm-summary').textContent = 'nvm ' + nvmState.nvmVersion + ' · Shell: ' +
      (nvmState.current || 'none') + ' · Default: ' + (nvmState.defaultVersion || 'none');
    ui('nvm-aliases').textContent = nvmState.aliases || 'No aliases.';
    const rows = ui('nvm-versions');
    rows.replaceChildren();
    for (const version of nvmState.versions) {
      const row = rows.insertRow();
      row.insertCell().textContent = version;
      row.insertCell().textContent = [
        version === nvmState.current ? 'Active in shell' : '',
        version === nvmState.defaultVersion ? 'Default' : ''
      ].filter(Boolean).join(' · ') || 'Installed';
      const actions = row.insertCell();
      const controls = document.createElement('div');
      controls.className = 'controls';
      const setDefault = button('Set default', () => void runNvm(() => api.nvm.change('setAlias', 'default', version), 'Setting default…'));
      setDefault.disabled = nvmBusy || version === nvmState.defaultVersion;
      const remove = button('Remove', () => {
        if (window.confirm('Remove Node ' + version + '?')) {
          void runNvm(() => api.nvm.change('uninstall', version), 'Removing ' + version + '…');
        }
      });
      remove.disabled = nvmBusy;
      controls.append(setDefault, remove);
      actions.append(controls);
    }
    if (!nvmState.versions.length) rows.insertRow().insertCell().textContent = 'No nvm-managed versions installed.';
    for (const control of ui('nvm-controls').querySelectorAll('form button')) control.disabled = nvmBusy;
  }

  async function runNvm(action, pending) {
    if (nvmBusy) return false;
    nvmBusy = true;
    ui('nvm-refresh').disabled = true;
    ui('nvm-message').textContent = pending;
    fillVersions();
    try {
      nvmState = await action();
      ui('nvm-message').textContent = nvmState.available ? '' : 'nvm is not available in your login shell.';
      return nvmState.available;
    } catch (error) {
      ui('nvm-message').textContent = message(error);
      return false;
    } finally {
      nvmBusy = false;
      ui('nvm-refresh').disabled = false;
      fillVersions();
    }
  }

  const fieldIds = {
    theme: 'shell-theme', plugins: 'shell-plugins',
    historySize: 'shell-history-size', saveHistory: 'shell-save-history'
  };
  let previewSettings = {};

  function fillSettings(settings) {
    previewSettings = settings;
    for (const [field, id] of Object.entries(fieldIds)) {
      ui(id).disabled = settings[field] === null;
      ui(id).placeholder = settings[field] === null ? 'Edit in proposed file' : '';
      ui(id).value = settings[field] ?? '';
    }
  }

  function loadShell(state) {
    shellState = state;
    ui('shell-path').textContent = state.file + (state.exists ? '' : ' · New file');
    ui('shell-original').value = state.contents;
    ui('shell-proposed').value = state.contents;
    fillSettings(state.settings);
    ui('shell-controls').hidden = false;
  }

  async function runShell(action, pending) {
    if (shellBusy) return;
    shellBusy = true;
    ui('shell-message').textContent = pending;
    const buttons = ui('shell').querySelectorAll('button');
    for (const control of buttons) control.disabled = true;
    ui('shell-proposed').readOnly = true;
    try {
      ui('shell-message').textContent = await action() || '';
    } catch (error) {
      ui('shell-message').textContent = message(error);
    } finally {
      shellBusy = false;
      ui('shell-proposed').readOnly = false;
      for (const control of buttons) control.disabled = false;
    }
  }

  function showUpdate(state) {
    latestUpdate = state;
    ui('update-version').textContent = 'Installed version ' + state.installed;
    if (document.activeElement !== ui('update-url')) ui('update-url').value = state.feed;
    ui('update-banner').hidden = state.state !== 'available';
    ui('update-banner-text').textContent = state.state === 'available' ? 'Dev Studio ' + state.version + ' is available.' : '';
    ui('update-download').hidden = state.state !== 'available';
    ui('update-check').disabled = updateBusy || !state.feed;
    const status = {
      disabled: 'Add a release feed to enable version checks.',
      checking: 'Checking for an update…',
      current: 'Dev Studio is up to date.',
      available: 'Version ' + state.version + ' is available.',
      error: state.message
    };
    ui('update-message').textContent = (status[state.state] || '') +
      (state.checkedAt ? ' Checked ' + new Date(state.checkedAt).toLocaleString() + '.' : '');
  }

  async function runUpdate(action) {
    if (updateBusy) return;
    updateBusy = true;
    ui('update-check').disabled = true;
    ui('update-form').querySelector('button').disabled = true;
    ui('update-message').textContent = 'Checking release feed…';
    try {
      showUpdate(await action());
    } catch (error) {
      ui('update-message').textContent = message(error);
    } finally {
      updateBusy = false;
      ui('update-check').disabled = !latestUpdate?.feed;
      ui('update-form').querySelector('button').disabled = false;
    }
  }

  function readShell() {
    return runShell(async () => loadShell(await api.shell.read()), 'Reading .zshrc…');
  }

  ui('nvm-refresh').onclick = () => void runNvm(api.nvm.inspect, 'Reading nvm…');
  ui('nvm-install').onsubmit = async event => {
    event.preventDefault();
    const version = ui('nvm-version');
    if (await runNvm(() => api.nvm.change('install', version.value.trim()), 'Installing Node…')) version.value = '';
  };
  ui('nvm-alias').onsubmit = event => {
    event.preventDefault();
    void runNvm(() => api.nvm.change('setAlias', ui('alias-name').value.trim(), ui('alias-target').value.trim()), 'Saving alias…');
  };
  ui('alias-remove').onclick = () => {
    const name = ui('alias-name').value.trim();
    if (name && window.confirm('Remove the ' + name + ' alias?')) {
      void runNvm(() => api.nvm.change('removeAlias', name), 'Removing alias…');
    }
  };

  ui('shell-reload').onclick = () => {
    if (shellState && ui('shell-proposed').value !== shellState.contents && !window.confirm('Discard the proposed changes?')) return;
    void readShell();
  };
  ui('shell-reset').onclick = () => {
    loadShell(shellState);
    ui('shell-message').textContent = '';
  };
  ui('shell-settings').onsubmit = event => {
    event.preventDefault();
    void runShell(async () => {
      const changes = {};
      for (const [field, id] of Object.entries(fieldIds)) {
        const input = ui(id);
        if (!input.disabled && input.value !== previewSettings[field]) changes[field] = input.value.trim();
      }
      const result = await api.shell.preview(ui('shell-proposed').value, changes);
      ui('shell-proposed').value = result.contents;
      fillSettings(result.settings);
      return 'Review the proposed file before saving.';
    }, 'Preparing preview…');
  };
  ui('shell-save').onclick = () => {
    void runShell(async () => {
      const state = await api.shell.save(shellState.file, shellState.revision, ui('shell-proposed').value);
      loadShell(state);
      return state.backup ? 'Saved. Backup: ' + state.backup : 'Configuration saved.';
    }, 'Validating .zshrc…');
  };

  ui('update-form').onsubmit = event => {
    event.preventDefault();
    void runUpdate(() => api.updates.configure(ui('update-url').value.trim()));
  };
  ui('update-check').onclick = () => void runUpdate(api.updates.check);
  ui('update-download').onclick = () => void api.updates.download().catch(error => {
    ui('update-message').textContent = message(error);
  });
  ui('update-banner-open').onclick = () => document.querySelector('[data-page="updates"]').click();
  api.updates.onChange(showUpdate);
  void api.updates.read().then(showUpdate).catch(error => { ui('update-message').textContent = message(error); });

  for (const entry of document.querySelectorAll('nav button')) {
    entry.addEventListener('click', () => {
      if (entry.dataset.page === 'node' && !nvmState) void runNvm(api.nvm.inspect, 'Reading nvm…');
      if (entry.dataset.page === 'shell' && !shellState) void readShell();
    });
  }
})();
