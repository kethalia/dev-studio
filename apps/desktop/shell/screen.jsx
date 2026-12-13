import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { Tabs } from '@base-ui/react/tabs';
import { readSettings } from '../../../packages/core/zsh-settings.cjs';
import { Input } from '@base-ui/react/input';
import { Check, ExternalLink, SquareTerminal, ZoomIn } from 'lucide-react';
import { Action, cleanError, Confirm, DialogFrame, Feedback, Header, IconButton, SearchField, TickBox, TooltipLabel } from '../ui.jsx';
import { shellCatalog } from './catalog.js';

const fields = [
  ['theme', 'shell-theme', 'Theme name'],
  ['plugins', 'shell-plugins', 'Plugin names'],
  ['historySize', 'shell-history-size', 'Commands to keep in memory'],
  ['saveHistory', 'shell-save-history', 'Commands to save across sessions']
];
const pluginsFrom = value => new Set((value ?? '').split(/\s+/).filter(Boolean));
const matchesSearch = (entry, query) => (entry.title + ' ' + entry.description).toLowerCase().includes(query.trim().toLowerCase());
const editorText = text => text.replace(/\r\n/g, '\n');

function DocLink({ children, url, open }) {
  return <Action icon={ExternalLink} className="link-button" onClick={() => open(url)}>{children}</Action>;
}

function ThemeCard({ theme, chosen, busy, onChange, open }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const zoom = 'Enlarge ' + theme.title + ' preview';
  return <article className={'theme' + (chosen ? ' chosen' : '')}>
    <Button className="theme-choice" data-theme={theme.id} aria-label={'Choose ' + theme.title} aria-pressed={chosen}
      disabled={busy} onClick={() => onChange(theme.id)}>
      {!theme.preview || failed ? <span className="terminal-preview preview-missing">
        <SquareTerminal size={20} aria-hidden="true" />
        {failed ? 'Preview unavailable' : 'No official preview'}
      </span> : <span className="terminal-preview">
        {!loaded && <span>Loading preview…</span>}
        <img loading="lazy" alt={'Official ' + theme.title + ' preview'} src={theme.preview} referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      </span>}
      <strong>{theme.title}{chosen && <Check size={16} aria-hidden="true" />}</strong>
      {theme.description && <small>{theme.description}</small>}
    </Button>
    <div className="theme-links">
      {loaded && <Dialog.Root>
        <TooltipLabel label={zoom}>
          <Dialog.Trigger aria-label={zoom} className="icon-button"><ZoomIn size={16} aria-hidden="true" /></Dialog.Trigger>
        </TooltipLabel>
        <DialogFrame title={theme.title} id={'theme-preview-' + theme.id}>
          <img className="theme-full" alt={'Official ' + theme.title + ' preview'} src={theme.preview} referrerPolicy="no-referrer" />
          {theme.description && <p>{theme.description}</p>}
        </DialogFrame>
      </Dialog.Root>}
      <IconButton label={'Theme details for ' + theme.title} icon={ExternalLink} onClick={() => open(theme.url)} />
    </div>
  </article>;
}

function Themes({ value, original, busy, onChange, open }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const selected = shellCatalog.themes.find(theme => theme.id === value);
  const matches = shellCatalog.themes.filter(theme => matchesSearch(theme, query));
  const saved = matches.find(theme => theme.id === original);
  const shown = saved ? [saved, ...matches.filter(theme => theme !== saved)] : matches;
  return <>
    <div className="section-title">
      <div><h2>Choose a theme</h2><p>{value === null ? 'No editable Oh My Zsh theme found.' : 'Selected: ' + (selected?.title ?? (value || 'None'))}</p></div>
      <DocLink url="https://github.com/ohmyzsh/ohmyzsh/wiki/Themes" open={open}>Browse Oh My Zsh themes</DocLink>
    </div>
    {value !== null && <>
      <SearchField id="theme-search" className="catalog-search" value={query} onValueChange={text => { setQuery(text); setLimit(12); }}
        aria-label="Find a theme" placeholder="Find a theme" />
      <div className="theme-grid" id="theme-list" role="group" aria-label="Terminal themes">
        {shown.slice(0, limit).map(theme => <ThemeCard key={theme.id} theme={theme} chosen={theme.id === value}
          busy={busy} onChange={onChange} open={open} />)}
        {!shown.length && <p className="empty">No themes match your search.</p>}
      </div>
      {shown.length > limit && <Button className="catalog-more" onClick={() => setLimit(limit + 12)}>Show more themes</Button>}
    </>}
  </>;
}

function PluginPicker({ value, original, busy, onChange, open }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(16);
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const enabled = pluginsFrom(value);
  // Keep the ordering stable while toggling. Existing plugins still appear first when the file is loaded.
  const baseline = pluginsFrom(original);
  const matches = shellCatalog.plugins.filter(plugin => (!onlyEnabled || enabled.has(plugin.id)) && matchesSearch(plugin, query))
    .sort((a, b) => Number(baseline.has(b.id)) - Number(baseline.has(a.id)));
  const custom = [...enabled].filter(name => !shellCatalog.plugins.some(plugin => plugin.id === name));

  function toggle(plugin, checked) {
    const next = new Set(enabled);
    if (checked) next.add(plugin.id);
    else next.delete(plugin.id);
    onChange([...next].join(' '));
  }

  return <>
    <div className="section-title"><div><h2>Terminal shortcuts</h2><p>Turn on the extras you want to use in Terminal. Save to apply them in new windows.</p></div></div>
    {value !== null && <div id="shell-plugin-picker" className="plugin-picker plugin-catalog">
      <div className="controls plugin-filter">
        <SearchField id="plugin-search" value={query} onValueChange={text => { setQuery(text); setLimit(16); }}
          aria-label="Find a plugin" placeholder="Find a plugin" />
        <label className="inline-check"><TickBox checked={onlyEnabled} onCheckedChange={setOnlyEnabled} />Enabled only</label>
      </div>
      <div id="plugin-list">
        {matches.slice(0, limit).map(plugin => <div className="plugin-option" key={plugin.id}>
          <div className="plugin-choice">
            <TickBox data-plugin={plugin.id} aria-labelledby={'plugin-name-' + plugin.id} aria-describedby={'plugin-desc-' + plugin.id}
              checked={enabled.has(plugin.id)} disabled={busy} onCheckedChange={checked => toggle(plugin, checked)} />
            <div className="plugin-text">
              <span id={'plugin-name-' + plugin.id} onClick={() => { if (!busy) toggle(plugin, !enabled.has(plugin.id)); }}>{plugin.title}</span>
              <small id={'plugin-desc-' + plugin.id}>{plugin.description}</small>
            </div>
          </div>
          <IconButton label={'Plugin details for ' + plugin.title} icon={ExternalLink} onClick={() => open(plugin.url)} />
        </div>)}
        {!matches.length && <p className="empty">{onlyEnabled && !query ? 'No catalog plugins are enabled.' : 'No plugins match this filter.'}</p>}
        {custom.length > 0 && <p className="empty">Custom plugins enabled · {custom.join(', ')}</p>}
      </div>
      {matches.length > limit && <Button className="catalog-more" onClick={() => setLimit(limit + 16)}>Show more plugins</Button>}
    </div>}
  </>;
}

function AdvancedShell({ state, contents, setContents, settings, fieldValues, setFieldValues, busy, draft, preview }) {
  return <div className="advanced advanced-body" id="shell-advanced">
    <p id="shell-path" title={state.backup ? 'Backup saved to ' + state.backup : undefined}>{state.file}{!state.exists && ' (new file)'}</p>
    <form onSubmit={event => {
      event.preventDefault();
      const changes = {};
      for (const [field] of fields) {
        if (settings[field] !== null && fieldValues[field] !== settings[field]) changes[field] = fieldValues[field].trim();
      }
      preview(changes);
    }}>
      <div className="field-grid">
        {fields.map(([field, id, label]) => <div className="field-row" key={field}>
          <label htmlFor={id}>{label}</label><Input id={id} value={fieldValues[field] ?? ''}
            disabled={busy || settings[field] === null} placeholder={settings[field] === null ? 'Edit in proposed file' : ''}
            inputMode={field.includes('istory') ? 'numeric' : undefined}
            onValueChange={value => setFieldValues(previous => ({ ...previous, [field]: value }))} />
        </div>)}
      </div>
      <div className="controls">
        <Button type="submit" disabled={busy || !draft}>Apply to preview</Button>
        {draft && <Button type="button" disabled={busy} onClick={() => setFieldValues(settings)}>Reset fields</Button>}
        <small>{draft ? 'Apply these values before editing the file.' : 'Review the proposed file before saving.'}</small>
      </div>
    </form>
    <div className="file-grid">
      <label htmlFor="shell-original">On disk<textarea id="shell-original" value={editorText(state.contents)} readOnly spellCheck={false} /></label>
      <label htmlFor="shell-proposed">Proposed .zshrc<textarea id="shell-proposed" value={contents} readOnly={busy || draft}
        spellCheck={false} onChange={event => setContents(event.target.value)} /></label>
    </div>
  </div>;
}

function ConfigurationHistory({ state, busy, changed, restore, api }) {
  const [comparison, setComparison] = useState(null);
  const snapshots = state.snapshots ?? [];
  useEffect(() => setComparison(null), [state]);
  async function compare(id) {
    if (comparison?.id === id) return setComparison(null);
    setComparison({ id, loading: true });
    try {
      const contents = await api.readSnapshot(state.file, state.revision, id);
      setComparison({ id, contents });
    } catch (error) {
      setComparison({ id, error: cleanError(error) });
    }
  }

  return <div id="shell-history" className="advanced advanced-body">
    <h2>Configuration history</h2>
    <p>Compare a saved .zshrc with the file on disk. Restoring replaces the file and keeps a copy of the previous version.</p>
    {snapshots.length ? <ul className="shell-history-list">
      {snapshots.map(snapshot => {
        const date = new Date(snapshot.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' });
        return <li key={snapshot.id}>
          <time dateTime={snapshot.date}>{date}</time>
          <div className="controls">
            <Button aria-label={(comparison?.id === snapshot.id ? 'Hide comparison' : 'Compare') + ' · ' + date} aria-expanded={comparison?.id === snapshot.id} disabled={busy || comparison?.loading}
              onClick={() => void compare(snapshot.id)}>{comparison?.id === snapshot.id ? 'Hide comparison' : 'Compare'}</Button>
            <Confirm trigger="Restore…" aria-label={'Restore configuration from ' + date} title="Restore this configuration?"
              description={'Restore the .zshrc saved on ' + date + '. Dev Studio will save a copy of the current file first.' +
                (changed ? ' This will also discard your unsaved edits.' : '')}
              action="Restore configuration" destructive={changed} disabled={busy || comparison?.loading} confirm={() => restore(snapshot.id)} />
          </div>
          {comparison?.id === snapshot.id && (comparison.loading || comparison.error ?
            <output role="status">{comparison.error || 'Reading saved configuration…'}</output> :
            <div className="file-grid">
              <label>On disk<textarea value={state.contents} readOnly spellCheck={false} /></label>
              <label>Saved configuration<textarea value={comparison.contents} readOnly spellCheck={false} /></label>
            </div>)}
        </li>;
      })}
    </ul> : <p>Previous versions appear here after you save changes to an existing configuration.</p>}
  </div>;
}

function changeSummary(before, after) {
  const changes = [];
  if (before.theme !== after.theme) changes.push('Theme: ' + (after.theme || 'custom'));
  const original = pluginsFrom(before.plugins);
  const proposed = pluginsFrom(after.plugins);
  const added = [...proposed].filter(name => !original.has(name));
  const removed = [...original].filter(name => !proposed.has(name));
  if (added.length) changes.push('Add ' + added.join(', '));
  if (removed.length) changes.push('Remove ' + removed.join(', '));
  return changes.join(' · ') || 'Unsaved edits to .zshrc';
}

export function ShellScreen({ api, active, onDirtyChange }) {
  const [state, setState] = useState(null);
  const [contents, setContents] = useState('');
  const [settings, setSettings] = useState({});
  const [fieldValues, setFieldValues] = useState({});
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const loaded = useRef(false);
  const draft = fields.some(([key]) => fieldValues[key] !== settings[key]);
  const changed = draft || Boolean(state && editorText(state.contents) !== contents);
  useEffect(() => onDirtyChange(changed), [changed, onDirtyChange]);

  function accept(next) {
    loaded.current = true;
    setState(next);
    setContents(editorText(next.contents));
    setSettings(next.settings);
    setFieldValues(next.settings);
  }

  async function run(action, progress = '') {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    setMessage(progress);
    try {
      setMessage(await action() || '');
    } catch (error) {
      setFailed(true);
      setMessage(cleanError(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function preview(changes) {
    void run(async () => {
      const proposed = await api.shell.preview(contents, changes);
      setContents(editorText(proposed.contents));
      setSettings(proposed.settings);
      setFieldValues(proposed.settings);
    });
  }

  function read() {
    void run(async () => accept(await api.shell.read()), 'Reading your terminal settings…');
  }

  function restore(id) {
    void run(async () => {
      accept(await api.shell.restore(state.file, state.revision, id));
      return 'Configuration restored. Open a new terminal to use it.';
    }, 'Restoring configuration…');
  }

  function open(url) {
    void api.software.open(url).catch(error => { setFailed(true); setMessage(cleanError(error)); });
  }

  useEffect(() => {
    if (!active || loaded.current) return;
    read();
  }, [active]);

  return <>
    <Header id="shell-title" title="Terminal setup" description="Choose how your terminal looks and what shortcuts it offers.">
      {changed ? <Confirm trigger="Reload settings" title="Discard your changes and reload?"
        description="Dev Studio will read the current file from disk." action="Discard and reload" destructive disabled={busy} confirm={read} /> :
        <Button id="shell-reload" disabled={busy} onClick={read}>Reload settings</Button>}
    </Header>
    <Feedback id="shell-message" busy={busy} failed={failed} dismiss={state ? () => setMessage('') : undefined}>{message}</Feedback>
    {state && <>
      <Tabs.Root defaultValue="themes">
        <Tabs.List className="section-tabs" aria-label="Terminal settings">
          <Tabs.Tab value="themes">Themes</Tabs.Tab>
          <Tabs.Tab value="plugins">Plugins <small>{pluginsFrom(settings.plugins).size} on</small></Tabs.Tab>
          <Tabs.Tab value="advanced">File preview</Tabs.Tab>
          <Tabs.Tab value="history">History <small>{state.snapshots?.length ?? 0}</small></Tabs.Tab>
          <Tabs.Indicator className="tab-line" />
        </Tabs.List>
        <Tabs.Panel value="themes" keepMounted>
          <Themes value={settings.theme} original={state.settings.theme} busy={busy || draft} onChange={theme => preview({ theme })} open={open} />
          {settings.theme === null && <p className="callout">Edit your custom theme in File preview.</p>}
        </Tabs.Panel>
        <Tabs.Panel value="plugins" keepMounted>
          <PluginPicker value={settings.plugins} original={state.settings.plugins} busy={busy || draft}
            onChange={plugins => preview({ plugins })} open={open} />
          {settings.plugins === null && <p className="callout">Edit your custom plugin list in File preview.</p>}
        </Tabs.Panel>
        <Tabs.Panel value="advanced">
          <AdvancedShell state={state} contents={contents} setContents={text => {
            const parsed = readSettings(text);
            setContents(text);
            setSettings(parsed);
            setFieldValues(parsed);
          }} settings={settings} fieldValues={fieldValues} setFieldValues={setFieldValues} busy={busy} draft={draft} preview={preview} />
        </Tabs.Panel>
        <Tabs.Panel value="history">
          <ConfigurationHistory key={state.revision} api={api.shell} state={state} busy={busy} changed={changed} restore={restore} />
        </Tabs.Panel>
      </Tabs.Root>
      <div className="save-bar" hidden={!changed}>
        <p aria-live="polite">{draft ? 'Apply or reset the fields in File preview to continue.' : changeSummary(state.settings, settings)}</p>
        <div className="controls">
          <Confirm id="shell-reset" trigger="Discard edits…" title="Discard unsaved terminal settings?"
            description="This restores the preview to the last loaded configuration. The file on disk stays unchanged."
            action="Discard edits" disabled={!changed || busy} destructive confirm={() => { accept(state); setMessage(''); }} />
          <Button id="shell-save" className="primary" disabled={!changed || busy || draft} onClick={() => void run(async () => {
            const saved = await api.shell.save(state.file, state.revision, contents);
            accept(saved);
            return 'Settings saved. Open a new terminal to use them.' + (saved.backup ? ' A backup was created.' : '');
          }, 'Checking and saving settings…')}>Save settings</Button>
        </div>
      </div>
    </>}
  </>;
}
