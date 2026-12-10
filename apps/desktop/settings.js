(() => {
  const ui = byId;
  const api = window.studio;
  let nvmState;
  let releases;
  let nvmBusy = false;
  let releaseBusy = false;
  let catalogError = false;
  let shellState;
  let shellBusy = false;
  let previewSettings = {};
  let themeLimit = 12;
  let pluginLimit = 16;
  const fieldIds = {
    theme: 'shell-theme', plugins: 'shell-plugins',
    historySize: 'shell-history-size', saveHistory: 'shell-save-history'
  };

  function nodeSummary(label, value) {
    const item = element('div');
    item.append(element('small', label), element('strong', !value || value === 'N/A' ? 'Not set' : value));
    return item;
  }

  function patchRow(entry, installed, open) {
    const patch = element('details', '', 'version-patch');
    patch.dataset.version = 'patch-' + entry.version;
    patch.open = open;
    const actions = element('div', '', 'controls patch-actions');
    const currentDefault = entry.version === nvmState.defaultVersion;
    const label = currentDefault ? 'Terminal default' : installed ? 'Installed' : entry.lts ? entry.lts + ' support release' : '';
    const summary = element('summary', entry.version.slice(1));
    if (label) summary.append(element('small', label));
    patch.append(summary, actions);
    if (installed) {
      const setDefault = actionButton('Use by default', () => void runNvm(
        () => api.nvm.change('setAlias', 'default', entry.version), 'Changing the default version…'));
      setDefault.disabled = nvmBusy || currentDefault;
      const remove = actionButton('Remove', () => {
        if (window.confirm('Remove Node.js ' + entry.version.slice(1) + ' from this Mac?')) {
          void runNvm(() => api.nvm.change('uninstall', entry.version), 'Removing Node.js…');
        }
      });
      remove.disabled = nvmBusy || currentDefault;
      if (currentDefault) remove.title = 'Choose a different default before removing this version';
      actions.append(setDefault, remove);
    } else {
      const install = actionButton('Install', () => void runNvm(
        () => api.nvm.change('install', entry.version), 'Installing Node.js ' + entry.version.slice(1) + '…'));
      install.disabled = nvmBusy;
      actions.append(install);
    }
    return patch;
  }

  function fillVersions() {
    ui('nvm-controls').hidden = !nvmState?.available;
    if (!nvmState?.available) return;
    ui('nvm-summary').replaceChildren(nodeSummary('New terminals use', nvmState.defaultVersion),
      nodeSummary('Version detected in your shell', nvmState.current));
    ui('nvm-aliases').textContent = nvmState.aliases || 'No version shortcuts yet.';
    const tree = ui('nvm-versions');
    const prior = tree.querySelectorAll('details').length > 0;
    const open = new Set([...tree.querySelectorAll('details[open]')].map(detail => detail.dataset.version));
    const installed = new Set(nvmState.versions);
    const entries = new Map((releases ?? []).map(entry => [entry.version, entry]));
    for (const version of installed) if (!entries.has(version)) entries.set(version, { version });
    const majors = new Map();
    const majorOrder = [...entries.values()].sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
    for (const entry of majorOrder) {
      if (ui('node-installed').checked && !installed.has(entry.version)) continue;
      const [major, minor] = entry.version.slice(1).split('.');
      if (!majors.has(major)) majors.set(major, new Map());
      const minors = majors.get(major);
      const group = major + '.' + minor;
      if (!minors.has(group)) minors.set(group, []);
      minors.get(group).push(entry);
    }
    tree.replaceChildren();
    for (const [major, minors] of majors) {
      const majorKey = 'major-' + major;
      const majorDetail = element('details', '', 'version-major');
      majorDetail.dataset.version = majorKey;
      const count = [...minors.values()].flat().filter(entry => installed.has(entry.version)).length;
      majorDetail.open = open.has(majorKey) || (!prior && count > 0);
      const title = element('summary', 'Node.js ' + major);
      title.append(element('small', count ? count + ' installed' : 'Available to install'));
      const majorBody = element('div', '', 'version-body');
      majorDetail.append(title, majorBody);
      for (const [minor, patches] of minors) {
        const minorDetail = element('details', '', 'version-minor');
        const minorKey = 'minor-' + minor;
        minorDetail.dataset.version = minorKey;
        const installedHere = patches.some(entry => installed.has(entry.version));
        minorDetail.open = open.has(minorKey) || (!prior && installedHere);
        const summary = element('summary', minor);
        summary.append(element('small', installedHere ? 'Installed' : patches.length + (patches.length === 1 ? ' release' : ' releases')));
        const body = element('div', '', 'version-body');
        body.append(...patches.map(entry => patchRow(entry, installed.has(entry.version),
          open.has('patch-' + entry.version) || (!prior && entry.version === nvmState.defaultVersion))));
        minorDetail.append(summary, body);
        majorBody.append(minorDetail);
      }
      tree.append(majorDetail);
    }
    if (!majors.size) tree.append(element('p', releaseBusy ? 'Loading releases…' : 'No versions to show.', 'empty'));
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
      ui('nvm-message').textContent = nvmState.available ? (catalogError ? 'Showing installed versions. Online releases could not be loaded.' : '') :
        'Install nvm and make it available in your terminal to manage Node.js here.';
      if (!nvmState.available) {
        ui('nvm-message').append(' ', actionButton('Open nvm setup', () => void api.software.open('https://github.com/nvm-sh/nvm#installing-and-updating'), 'link-button'));
      }
      return nvmState.available;
    } catch (error) {
      ui('nvm-message').textContent = errorMessage(error);
      return false;
    } finally {
      nvmBusy = false;
      ui('nvm-refresh').disabled = false;
      fillVersions();
    }
  }

  function loadNode() {
    if (!releaseBusy) {
      releaseBusy = true;
      catalogError = false;
      void api.software.node().then(items => { releases = items; }).catch(() => {
        catalogError = true;
        if (nvmState?.available && !nvmBusy) ui('nvm-message').textContent = 'Showing installed versions. Online releases could not be loaded.';
      }).finally(() => { releaseBusy = false; fillVersions(); });
    }
    return runNvm(api.nvm.inspect, 'Looking for Node.js versions…');
  }

  function docsButton(label, url) {
    const button = actionButton(label, () => {
      void api.software.open(url).catch(error => { ui('shell-message').textContent = errorMessage(error); });
    }, 'link-button with-icon');
    const icon = element('span', '', 'icon icon-external');
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    return button;
  }

  function fillThemeGrid() {
    const themes = ui('theme-list');
    const focused = themes.contains(document.activeElement) ? document.activeElement.dataset.theme : null;
    themes.replaceChildren();
    if (previewSettings.theme === null) {
      ui('theme-current').textContent = 'No editable Oh My Zsh theme found.';
      ui('theme-search').hidden = ui('theme-more').hidden = true;
      return;
    }
    const selected = shellCatalog.themes.find(theme => theme.id === previewSettings.theme);
    ui('theme-current').textContent = 'Selected: ' + (selected?.title ?? (previewSettings.theme || 'None'));
    ui('theme-search').hidden = false;
    const search = ui('theme-search').value.trim().toLowerCase();
    const matches = shellCatalog.themes.filter(theme =>
      (theme.title + ' ' + theme.description).toLowerCase().includes(search));
    const ordered = selected && matches.includes(selected) ? [selected, ...matches.filter(theme => theme !== selected)] : matches;
    ui('theme-more').hidden = ordered.length <= themeLimit;
    for (const theme of ordered.slice(0, themeLimit)) {
      const chosen = previewSettings.theme === theme.id;
      const tile = element('article', '', 'theme' + (chosen ? ' chosen' : ''));
      const choice = actionButton('', () => void preview({ theme: theme.id }), 'theme-choice');
      choice.dataset.theme = theme.id;
      choice.disabled = shellBusy;
      choice.setAttribute('aria-pressed', String(chosen));
      const frame = element('span', '', 'terminal-preview');
      if (theme.preview) {
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.alt = 'Official ' + theme.title + ' preview';
        image.src = theme.preview;
        image.referrerPolicy = 'no-referrer';
        image.onerror = () => { frame.textContent = 'Preview couldn’t load'; };
        frame.append(image);
      } else {
        frame.textContent = 'No official screenshot';
      }
      choice.append(frame, element('strong', theme.title));
      if (theme.description) choice.append(element('small', theme.description));
      tile.append(choice, docsButton('Theme details', theme.url));
      themes.append(tile);
    }
    if (!matches.length) themes.append(element('p', 'No themes match your search.', 'empty'));
    if (focused && !shellBusy) [...themes.querySelectorAll('button')].find(item => item.dataset.theme === focused)?.focus();
  }

  function fillPluginPicker() {
    const picker = ui('plugin-list');
    const focused = picker.contains(document.activeElement) ? document.activeElement.dataset.plugin : null;
    picker.replaceChildren();
    ui('shell-plugin-picker').hidden = previewSettings.plugins === null;
    if (previewSettings.plugins === null) return;
    const enabled = new Set(previewSettings.plugins.split(/\s+/).filter(Boolean));
    ui('plugin-summary').textContent = 'Choose plugins' + (enabled.size ? ' (' + enabled.size + ' on)' : '');
    const search = ui('plugin-search').value.trim().toLowerCase();
    const matches = shellCatalog.plugins.filter(plugin =>
      (plugin.title + ' ' + plugin.description).toLowerCase().includes(search));
    matches.sort((a, b) => Number(enabled.has(b.id)) - Number(enabled.has(a.id)));
    ui('plugin-more').hidden = matches.length <= pluginLimit;
    for (const plugin of matches.slice(0, pluginLimit)) {
      const option = element('div', '', 'plugin-option');
      const label = element('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = enabled.has(plugin.id);
      input.disabled = shellBusy;
      input.dataset.plugin = plugin.id;
      input.onchange = () => {
        const chosen = new Set(previewSettings.plugins.split(/\s+/).filter(Boolean));
        if (input.checked) chosen.add(plugin.id);
        else chosen.delete(plugin.id);
        void preview({ plugins: [...chosen].join(' ') });
      };
      const copy = element('span', plugin.title);
      copy.append(element('small', plugin.description));
      label.append(input, copy);
      option.append(label, docsButton('Plugin details', plugin.url));
      picker.append(option);
    }
    if (!matches.length) picker.append(element('p', 'No plugins match your search.', 'empty'));
    const custom = [...enabled].filter(name => !shellCatalog.plugins.some(plugin => plugin.id === name));
    if (custom.length) picker.append(element('p', 'Also on: ' + custom.join(', '), 'empty'));
    if (focused && !shellBusy) [...picker.querySelectorAll('input')].find(item => item.dataset.plugin === focused)?.focus();
  }

  function fillSettings(settings) {
    previewSettings = settings;
    for (const [field, id] of Object.entries(fieldIds)) {
      ui(id).disabled = settings[field] === null;
      ui(id).placeholder = settings[field] === null ? 'Edit in proposed file' : '';
      ui(id).value = settings[field] ?? '';
    }
    ui('shell-custom').hidden = settings.theme !== null && settings.plugins !== null;
    fillThemeGrid();
    fillPluginPicker();
  }

  function syncSave() {
    const changed = Boolean(shellState && ui('shell-proposed').value !== ui('shell-original').value);
    ui('shell-save').disabled = shellBusy || !changed;
    ui('shell-reset').disabled = shellBusy || !changed;
    ui('shell-save-status').textContent = changed ? 'Changes ready to save. A backup will be created.' : 'No unsaved changes.';
  }

  function loadShell(state) {
    shellState = state;
    ui('shell-path').textContent = state.file + (state.exists ? '' : ' (new file)');
    ui('shell-original').value = state.contents;
    ui('shell-proposed').value = state.contents;
    fillSettings(state.settings);
    ui('shell-controls').hidden = false;
    syncSave();
  }

  async function runShell(action, pending = '') {
    if (shellBusy) return;
    const focused = document.activeElement;
    const focusedTheme = focused?.dataset?.theme;
    const focusedPlugin = focused?.dataset?.plugin;
    shellBusy = true;
    ui('shell-message').textContent = pending;
    ui('shell-reload').disabled = true;
    ui('shell-proposed').readOnly = true;
    syncSave();
    try {
      ui('shell-message').textContent = await action() || '';
    } catch (error) {
      ui('shell-message').textContent = errorMessage(error);
    } finally {
      shellBusy = false;
      ui('shell-reload').disabled = false;
      ui('shell-proposed').readOnly = false;
      if (shellState) {
        fillThemeGrid();
        fillPluginPicker();
        if (focusedTheme) [...ui('theme-list').querySelectorAll('button')].find(item => item.dataset.theme === focusedTheme)?.focus();
        if (focusedPlugin) [...ui('plugin-list').querySelectorAll('input')].find(item => item.dataset.plugin === focusedPlugin)?.focus();
      }
      syncSave();
    }
  }

  function preview(changes) {
    return runShell(async () => {
      const result = await api.shell.preview(ui('shell-proposed').value, changes);
      ui('shell-proposed').value = result.contents;
      fillSettings(result.settings);
    });
  }

  function readShell() {
    return runShell(async () => loadShell(await api.shell.read()), 'Reading your terminal settings…');
  }

  ui('nvm-refresh').onclick = () => void loadNode();
  ui('node-installed').onchange = fillVersions;
  ui('nvm-install').onsubmit = async event => {
    event.preventDefault();
    const version = ui('nvm-version');
    if (await runNvm(() => api.nvm.change('install', version.value.trim()), 'Installing Node.js…')) version.value = '';
  };
  ui('nvm-alias').onsubmit = event => {
    event.preventDefault();
    void runNvm(() => api.nvm.change('setAlias', ui('alias-name').value.trim(), ui('alias-target').value.trim()), 'Saving version shortcut…');
  };
  ui('alias-remove').onclick = () => {
    const name = ui('alias-name').value.trim();
    if (name && window.confirm('Remove the ' + name + ' shortcut?')) {
      void runNvm(() => api.nvm.change('removeAlias', name), 'Removing shortcut…');
    }
  };
  ui('shell-reload').onclick = () => {
    if (shellState && ui('shell-proposed').value !== ui('shell-original').value && !window.confirm('Discard the proposed changes?')) return;
    void readShell();
  };
  ui('shell-reset').onclick = () => {
    loadShell(shellState);
    ui('shell-message').textContent = '';
  };
  ui('shell-proposed').oninput = syncSave;
  ui('theme-search').oninput = () => { themeLimit = 12; fillThemeGrid(); };
  ui('theme-more').onclick = () => { themeLimit += 12; fillThemeGrid(); };
  ui('plugin-search').oninput = () => { pluginLimit = 16; fillPluginPicker(); };
  ui('plugin-more').onclick = () => { pluginLimit += 16; fillPluginPicker(); };
  ui('shell-settings').onsubmit = event => {
    event.preventDefault();
    const changes = {};
    for (const [field, id] of Object.entries(fieldIds)) {
      const input = ui(id);
      if (!input.disabled && input.value !== previewSettings[field]) changes[field] = input.value.trim();
    }
    void preview(changes);
  };
  ui('shell-save').onclick = () => {
    void runShell(async () => {
      const state = await api.shell.save(shellState.file, shellState.revision, ui('shell-proposed').value);
      loadShell(state);
      if (state.backup) ui('shell-path').title = 'Backup saved to ' + state.backup;
      return 'Settings saved. Open a new terminal to use them.' + (state.backup ? ' A backup was created.' : '');
    }, 'Checking and saving settings…');
  };
  ui('theme-guide').onclick = () => {
    void api.software.open('https://github.com/ohmyzsh/ohmyzsh/wiki/Themes').catch(error => {
      ui('shell-message').textContent = errorMessage(error);
    });
  };

  for (const entry of document.querySelectorAll('nav button')) {
    entry.addEventListener('click', () => {
      if (entry.dataset.page === 'node' && !nvmState) void loadNode();
      if (entry.dataset.page === 'shell' && !shellState) void readShell();
    });
  }
})();
