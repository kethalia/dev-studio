import { useEffect, useRef, useState } from 'react';
import { Accordion } from '@base-ui/react/accordion';
import { Button } from '@base-ui/react/button';
import { Input } from '@base-ui/react/input';
import { Check, ChevronRight, Download, ExternalLink, Trash2 } from 'lucide-react';
import { Action, cleanError, Confirm, Disclosure, Feedback, Header, IconButton, TickBox } from '../ui.jsx';

function groupVersions(releases, installed, onlyInstalled) {
  const entries = new Map(releases.map(entry => [entry.version, entry]));
  for (const version of installed) if (!entries.has(version)) entries.set(version, { version });
  const ordered = [...entries.values()].sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
  const majors = new Map();
  for (const entry of ordered) {
    if (onlyInstalled && !installed.has(entry.version)) continue;
    const [major, minor] = entry.version.slice(1).split('.');
    if (!majors.has(major)) majors.set(major, new Map());
    const minors = majors.get(major);
    const group = major + '.' + minor;
    if (!minors.has(group)) minors.set(group, []);
    minors.get(group).push(entry);
  }
  return majors;
}

function VersionItem({ value, label, detail, children, className }) {
  return <Accordion.Item value={value} data-version={value} className={className}>
    <Accordion.Header className="version-header">
      <Accordion.Trigger className="disclosure-trigger"><ChevronRight size={14} aria-hidden="true" />
        <span>{label}</span>{detail && <small>{detail}</small>}
      </Accordion.Trigger>
    </Accordion.Header>
    <Accordion.Panel className="version-body disclosure-panel">{children}</Accordion.Panel>
  </Accordion.Item>;
}

function VersionTree({ releases, state, onlyInstalled, catalogBusy, busy, change }) {
  const [expanded, setExpanded] = useState({});
  const installed = new Set(state.versions);
  const majors = groupVersions(releases, installed, onlyInstalled);
  // Keep the user's browsing position separate from the installed-only view.
  const controls = (group, initial) => {
    const key = onlyInstalled ? 'installed-' + group : group;
    return {
      multiple: true,
      value: expanded[key] ?? initial,
      onValueChange: value => setExpanded(previous => ({ ...previous, [key]: value }))
    };
  };
  const installedIn = patches => patches.filter(entry => installed.has(entry.version)).length;
  const initialMajors = [...majors].filter(([, minors]) => installedIn([...minors.values()].flat())).map(([major]) => 'major-' + major);

  return <Accordion.Root className="version-tree" id="nvm-versions" {...controls('majors', initialMajors)}>
    {[...majors].map(([major, minors]) => {
      const key = 'major-' + major;
      const count = installedIn([...minors.values()].flat());
      const initialMinors = [...minors].filter(([, entries]) => installedIn(entries)).map(([minor]) => 'minor-' + minor);
      return <VersionItem key={key} value={key} className="version-major" label={'Node.js ' + major}
        detail={count ? count + ' installed' : 'Available to install'}>
        <Accordion.Root {...controls(key, initialMinors)}>
          {[...minors].map(([minor, patches]) => {
            const minorKey = 'minor-' + minor;
            const installedCount = installedIn(patches);
            const patchCount = patches.length + (patches.length === 1 ? ' patch' : ' patches');
            return <VersionItem key={minorKey} value={minorKey} className="version-minor" label={minor}
              detail={installedCount && !onlyInstalled ? patchCount + ' · ' + installedCount + ' installed' : patchCount}>
              {patches.map(entry => {
                const version = entry.version;
                const currentDefault = version === state.defaultVersion;
                const present = installed.has(version);
                const label = 'Node.js ' + version.slice(1);
                const detail = currentDefault ? 'Terminal default' : present ? 'Installed' : entry.lts ? entry.lts + ' · Long-term support' : '';
                const active = present && version === state.current;
                function apply(event, action, progress, ...args) {
                  // The action is replaced when the installation or default changes.
                  event.currentTarget.closest('.version-patch').focus();
                  void change(action, progress, ...args);
                }
                return <div key={version} data-version={'patch-' + version} className="version-patch"
                  role="group" tabIndex={-1} aria-label={label}>
                  <div className="patch-info">
                    <strong>{version.slice(1)}</strong>
                    {detail && <small className={present ? 'current' : undefined}>
                      {present && <Check size={14} aria-hidden="true" />}{detail}{active ? ' · In use' : ''}
                    </small>}
                  </div>
                  <div className="controls patch-actions">
                    {present ? <>
                      {!currentDefault && <Button disabled={busy} aria-label={'Use ' + label + ' by default'}
                        onClick={event => apply(event, 'setAlias', 'Changing the default version…', 'default', version)}>Make default</Button>}
                      {currentDefault ? <IconButton icon={Trash2} label={'Remove ' + label} destructive disabled
                        tooltip="Choose another default version before removing this one" /> :
                        <Confirm trigger={<Trash2 size={16} aria-hidden="true" />} className="icon-button row-icon destructive-icon"
                          aria-label={'Remove ' + label} tooltip={'Remove ' + label} title={'Remove ' + label + '?'}
                          description={'This uninstalls ' + label + ' through nvm. Other versions stay installed.' +
                            (active ? ' Your shell currently uses this version.' : '')} action="Remove" destructive disabled={busy}
                          confirm={() => void change('uninstall', 'Removing Node.js…', version)} />}
                    </> : <Action icon={Download} aria-label={'Install ' + label} disabled={busy}
                      onClick={event => apply(event, 'install', 'Installing ' + label + '…', version)}>Install</Action>}
                  </div>
                </div>;
              })}
            </VersionItem>;
          })}
        </Accordion.Root>
      </VersionItem>;
    })}
    {!majors.size && <p className="empty">{catalogBusy ? 'Loading releases…' : onlyInstalled ? 'No installed versions. Turn off Installed only to browse releases.' : 'No versions to show.'}</p>}
  </Accordion.Root>;
}

function VersionShortcuts({ state, busy, change }) {
  const [version, setVersion] = useState('');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');

  return <Disclosure label="Version shortcuts and manual install">
    <form onSubmit={async event => {
      event.preventDefault();
      if (await change('install', 'Installing Node.js…', version.trim())) setVersion('');
    }}>
      <label className="field-label" htmlFor="nvm-version">Install by version</label>
      <div className="controls">
        <Input id="nvm-version" placeholder="22 or lts/*" required maxLength={100} value={version} onValueChange={setVersion} />
        <Button type="submit" disabled={busy || !version.trim()}>Install</Button>
      </div>
    </form>
    <form onSubmit={event => {
      event.preventDefault();
      void change('setAlias', 'Saving version shortcut…', name.trim(), target.trim());
    }}>
      <div className="controls alias-fields">
        <label>Shortcut name<Input id="alias-name" placeholder="work" required maxLength={100} value={name} onValueChange={setName} /></label>
        <label>Points to<Input required id="alias-target" placeholder="22" maxLength={100} value={target} onValueChange={setTarget} /></label>
        <Button type="submit" disabled={busy || !name.trim() || !target.trim()}>Save shortcut</Button>
        <Confirm trigger="Remove" title={'Remove the ' + name.trim() + ' shortcut?'}
          description="Installed Node.js versions stay on this Mac." action="Remove" destructive disabled={busy || !name.trim()}
          confirm={() => void change('removeAlias', 'Removing shortcut…', name.trim())} />
      </div>
    </form>
    <pre>{state.aliases || 'No version shortcuts yet.'}</pre>
  </Disclosure>;
}

export function NodeScreen({ api, active }) {
  const [state, setState] = useState(null);
  const [releases, setReleases] = useState([]);
  const [busy, setBusy] = useState(false);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const pending = useRef(false);
  const catalogPending = useRef(false);
  const loaded = useRef(false);

  async function run(action, progress, success = '') {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    setMessage(progress);
    try {
      const next = await action();
      loaded.current = true;
      setState(next);
      setMessage(next.available ? success : '');
      return next.available;
    } catch (error) {
      setFailed(true);
      setMessage(cleanError(error));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function load() {
    if (!catalogPending.current) {
      catalogPending.current = true;
      setCatalogBusy(true);
      setCatalogError(false);
      void api.software.node().then(setReleases).catch(() => setCatalogError(true)).finally(() => {
        catalogPending.current = false;
        setCatalogBusy(false);
      });
    }
    void run(api.nvm.inspect, 'Looking for Node.js versions…');
  }

  useEffect(() => {
    if (!active) return;
    if (!loaded.current) load();
    else void run(api.nvm.inspect, 'Refreshing installed versions…');
  }, [active]);

  const change = (action, progress, ...args) => run(() => api.nvm.change(action, ...args), progress,
    action === 'install' ? 'Installed Node.js ' + args[0] + '.' :
      action === 'uninstall' ? 'Removed Node.js ' + args[0] + '.' :
      action === 'setAlias' && args[0] === 'default' ? 'New terminals will use ' + args[1] + '.' : 'Version shortcuts updated.');

  return <>
    <Header id="node-title" title="Node.js versions" description="Install versions side by side. Choose “Make default” to change what new terminals use.">
      <Button id="nvm-refresh" disabled={busy || catalogBusy} onClick={load}>Refresh versions</Button>
    </Header>
    <Feedback id="nvm-message" busy={busy} failed={failed || (!message && catalogError)}
      dismiss={message && state?.available ? () => { setMessage(''); setFailed(false); } : undefined}>
      {message || (catalogError && state?.available ? 'Online releases could not be loaded. Refresh versions to try again.' : '')}
    </Feedback>
    {state?.available === false && <section className="empty node-setup">
      <h2>Node Version Manager wasn’t detected</h2>
      <p>Dev Studio uses nvm to install and switch versions. Follow the setup instructions, then refresh versions here.</p>
      <Action icon={ExternalLink} onClick={() => void api.software.open('https://github.com/nvm-sh/nvm#installing-and-updating')
        .catch(error => { setFailed(true); setMessage(cleanError(error)); })}>Open nvm setup</Action>
    </section>}
    {state?.available && <>
      {message && catalogError && <p className="attention catalog-warning">Only installed versions are shown. Refresh versions to retry the online list.</p>}
      <div className="node-summary">
        {[['New terminals use', state.defaultVersion], ['Version detected in your shell', state.current]].map(([label, version]) =>
          <div key={label}><small>{label}</small><strong>{!version || version === 'N/A' ? 'Not set' : version}</strong></div>)}
      </div>
      <div className="section-title"><h2>Browse versions</h2>
        <label className="inline-check"><TickBox id="node-installed" checked={onlyInstalled} onCheckedChange={setOnlyInstalled} />Installed only</label>
      </div>
      <VersionTree releases={releases} state={state} onlyInstalled={onlyInstalled} catalogBusy={catalogBusy} busy={busy} change={change} />
      <VersionShortcuts state={state} busy={busy} change={change} />
    </>}
  </>;
}
