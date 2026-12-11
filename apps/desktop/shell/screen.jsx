import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Input } from '@base-ui/react/input';
import { ExternalLink } from 'lucide-react';
import { Action, cleanError, Confirm, Disclosure, Header, SearchField, TickBox } from '../ui.jsx';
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

function ThemeImage({ theme }) {
  const [failed, setFailed] = useState(false);
  return <span className="terminal-preview">
    {!theme.preview ? 'No official screenshot' : failed ? 'Preview couldn’t load' :
      <img loading="lazy" alt={'Official ' + theme.title + ' preview'} src={theme.preview} referrerPolicy="no-referrer"
        onError={() => setFailed(true)} />}
  </span>;
}

function Themes({ value, busy, onChange, open }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const selected = shellCatalog.themes.find(theme => theme.id === value);
  const matches = shellCatalog.themes.filter(theme => matchesSearch(theme, query));
  const shown = selected && matches.includes(selected) ? [selected, ...matches.filter(theme => theme !== selected)] : matches;
  return <>
    <div className="section-title">
      <div><h2>Choose a theme</h2><p>{value === null ? 'No editable Oh My Zsh theme found.' : 'Selected: ' + (selected?.title ?? (value || 'None'))}</p></div>
      <DocLink url="https://github.com/ohmyzsh/ohmyzsh/wiki/Themes" open={open}>Browse Oh My Zsh themes</DocLink>
    </div>
    {value !== null && <>
      <SearchField id="theme-search" className="catalog-search" value={query} onValueChange={text => { setQuery(text); setLimit(12); }}
        aria-label="Find a theme" placeholder="Find a theme" />
      <div className="theme-grid" id="theme-list" role="group" aria-label="Terminal themes">
        {shown.slice(0, limit).map(theme => <article key={theme.id} className={'theme' + (theme.id === value ? ' chosen' : '')}>
          <Button className="theme-choice" data-theme={theme.id} aria-pressed={theme.id === value} disabled={busy}
            onClick={() => onChange(theme.id)}>
            <ThemeImage theme={theme} /><strong>{theme.title}</strong>
            {theme.description && <small>{theme.description}</small>}
          </Button>
          <DocLink url={theme.url} open={open}>Theme details</DocLink>
        </article>)}
        {!shown.length && <p className="empty">No themes match your search.</p>}
      </div>
      {shown.length > limit && <Button className="catalog-more" onClick={() => setLimit(limit + 12)}>Show more themes</Button>}
    </>}
  </>;
}

function PluginPicker({ value, original, busy, onChange, open }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(16);
  const enabled = pluginsFrom(value);
  // Keep the ordering stable while toggling. Existing plugins still appear first when the file is loaded.
  const baseline = pluginsFrom(original);
  const matches = shellCatalog.plugins.filter(plugin => matchesSearch(plugin, query))
    .sort((a, b) => Number(baseline.has(b.id)) - Number(baseline.has(a.id)));
  const custom = [...enabled].filter(name => !shellCatalog.plugins.some(plugin => plugin.id === name));

  function toggle(plugin, checked) {
    const next = new Set(enabled);
    if (checked) next.add(plugin.id);
    else next.delete(plugin.id);
    onChange([...next].join(' '));
  }

  return <>
    <div className="section-title"><div><h2>Terminal shortcuts</h2><p>Turn on the extras you want to use in Terminal.</p></div></div>
    {value !== null && <Disclosure id="shell-plugin-picker" className="plugin-picker" panelClass="plugin-catalog"
      label={'Choose plugins' + (enabled.size ? ' (' + enabled.size + ' on)' : '')}>
      <SearchField id="plugin-search" value={query} onValueChange={text => { setQuery(text); setLimit(16); }}
        aria-label="Find a plugin" placeholder="Find a plugin" />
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
          <DocLink url={plugin.url} open={open}>Plugin details</DocLink>
        </div>)}
        {!matches.length && <p className="empty">No plugins match your search.</p>}
        {custom.length > 0 && <p className="empty">Also on: {custom.join(', ')}</p>}
      </div>
      {matches.length > limit && <Button className="catalog-more" onClick={() => setLimit(limit + 16)}>Show more plugins</Button>}
    </Disclosure>}
  </>;
}

function AdvancedShell({ state, contents, setContents, settings, fieldValues, setFieldValues, busy, preview }) {
  return <Disclosure id="shell-advanced" label="Advanced settings and file preview">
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
            disabled={settings[field] === null} placeholder={settings[field] === null ? 'Edit in proposed file' : ''}
            inputMode={field.includes('istory') ? 'numeric' : undefined}
            onValueChange={value => setFieldValues(previous => ({ ...previous, [field]: value }))} />
        </div>)}
      </div>
      <Button type="submit" disabled={busy}>Apply to preview</Button>
    </form>
    <div className="file-grid">
      <label htmlFor="shell-original">On disk<textarea id="shell-original" value={editorText(state.contents)} readOnly spellCheck={false} /></label>
      <label htmlFor="shell-proposed">Proposed .zshrc<textarea id="shell-proposed" value={contents} readOnly={busy}
        spellCheck={false} onChange={event => setContents(event.target.value)} /></label>
    </div>
  </Disclosure>;
}

function ConfigurationHistory({ snapshots, busy, changed, restore }) {
  return <Disclosure id="shell-history" label="Configuration history">
    {snapshots.length ? <ul className="shell-history-list">
      {snapshots.map(snapshot => {
        const date = new Date(snapshot.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' });
        return <li key={snapshot.id}>
          <time dateTime={snapshot.date}>{date}</time>
          <Confirm trigger="Restore" aria-label={'Restore configuration from ' + date} title="Restore this configuration?"
            description={'Restore the .zshrc saved on ' + date + '. Dev Studio will save a copy of the current file first.' +
              (changed ? ' This will also discard your unsaved edits.' : '')}
            action="Restore configuration" disabled={busy} confirm={() => restore(snapshot.id)} />
        </li>;
      })}
    </ul> : <p>Previous versions appear here after you save changes to an existing configuration.</p>}
  </Disclosure>;
}

export function ShellScreen({ api, active }) {
  const [state, setState] = useState(null);
  const [contents, setContents] = useState('');
  const [settings, setSettings] = useState({});
  const [fieldValues, setFieldValues] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const loaded = useRef(false);
  const changed = Boolean(state && editorText(state.contents) !== contents);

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
    setMessage(progress);
    try {
      setMessage(await action() || '');
    } catch (error) {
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
    void api.software.open(url).catch(error => setMessage(cleanError(error)));
  }

  useEffect(() => {
    if (!active || loaded.current) return;
    read();
  }, [active]);

  return <>
    <Header id="shell-title" title="Terminal setup" description="Choose how your terminal looks and what shortcuts it offers.">
      {changed ? <Confirm trigger="Reload settings" title="Discard your changes and reload?"
        description="Dev Studio will read the current file from disk." action="Discard and reload" disabled={busy} confirm={read} /> :
        <Button id="shell-reload" disabled={busy} onClick={read}>Reload settings</Button>}
    </Header>
    <output id="shell-message" aria-live="polite">{message}</output>
    {state && <>
      <Themes value={settings.theme} busy={busy} onChange={theme => preview({ theme })} open={open} />
      <PluginPicker value={settings.plugins} original={state.settings.plugins} busy={busy}
        onChange={plugins => preview({ plugins })} open={open} />
      {(settings.theme === null || settings.plugins === null) && <p className="callout">
        This setup uses custom values or has no Oh My Zsh theme or plugin list. You can edit those settings in the file below.
      </p>}
      <AdvancedShell state={state} contents={contents} setContents={setContents} settings={settings} fieldValues={fieldValues}
        setFieldValues={setFieldValues} busy={busy} preview={preview} />
      <ConfigurationHistory snapshots={state.snapshots ?? []} busy={busy} changed={changed} restore={restore} />
      <div className="save-bar">
        <p aria-live="polite">{changed ? 'Changes ready to save.' : 'No unsaved changes.'}</p>
        <div className="controls">
          <Button id="shell-reset" disabled={!changed || busy} onClick={() => { accept(state); setMessage(''); }}>Discard edits</Button>
          <Button id="shell-save" className="primary" disabled={!changed || busy} onClick={() => void run(async () => {
            const saved = await api.shell.save(state.file, state.revision, contents);
            accept(saved);
            return 'Settings saved. Open a new terminal to use them.' + (saved.backup ? ' A backup was created.' : '');
          }, 'Checking and saving settings…')}>Save settings</Button>
        </div>
      </div>
    </>}
  </>;
}
