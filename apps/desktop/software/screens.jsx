import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { ArrowUpToLine, ListFilter, Plus, Trash2 } from 'lucide-react';
import { Input } from '@base-ui/react/input';
import { cleanError, Confirm, Disclosure, Header, IconButton } from '../ui.jsx';
import { VersionDialog } from './version-dialog.jsx';

function InventoryActions({ item, busy, manage, update, remove }) {
  const name = item.name;
  if (!item.installed) return <IconButton icon={Plus} label={'Install ' + name} disabled={busy || !item.manager}
    tooltip={item.manager ? 'Install ' + name : 'Installer unavailable for ' + name}
    onClick={event => manage(item, event.currentTarget)} />;

  const canManage = item.manager && item.manager !== 'brew-alternative';
  const canUpdate = canManage && item.updateState === 'available' && item.latest;
  return <>
    <IconButton icon={ListFilter} label={'Manage ' + name + ' versions'} disabled={busy || !item.manager}
      onClick={event => manage(item, event.currentTarget)} />
    {canUpdate && <Confirm trigger={<ArrowUpToLine size={16} aria-hidden="true" />} className="icon-button row-icon"
      aria-label={'Update ' + name} tooltip={'Update to ' + item.latest}
      title={'Update ' + name + ' to ' + item.latest + '?'} description="Dev Studio will use the detected installer to apply this update."
      action="Update" disabled={busy} confirm={() => update(item)} />}
    {!canUpdate && <IconButton icon={ArrowUpToLine} label={'Update ' + name} disabled
      tooltip={!canManage ? 'Automatic update unavailable for this installation' :
        item.updateState === 'current' ? name + ' is up to date' : 'Check for updates to find the latest version'} />}
    {item.removal ? <Confirm trigger={<Trash2 size={16} aria-hidden="true" />} className="icon-button row-icon destructive-icon"
      aria-label={'Delete ' + name} tooltip={'Delete ' + name} title={'Delete ' + name + '?'}
      description={item.removal === 'nvm-files' ? 'The nvm script will be moved to Trash. Installed Node.js versions and aliases stay on disk.' :
        item.removal === 'trash' || item.removal === 'bun-files' ? 'The installed copy will be moved to Trash.' :
        item.removal === 'corepack' ? 'This disables the Yarn shims managed by Corepack.' : 'This removes the installed version using its package manager.'}
      action="Delete" destructive disabled={busy} confirm={() => remove(item)} /> :
      <IconButton icon={Trash2} label={'Delete ' + name} tooltip="Removal unavailable for this installation" destructive disabled />}
  </>;
}

function Inventory({ apps, items, busy, message, check, manage, update, remove }) {
  const heading = apps ? 'apps-title' : 'tool-title';
  return <section id={apps ? 'apps' : 'tools'} className="pane" aria-labelledby={heading} hidden={items === null}>
    <Header id={heading} title={apps ? 'Apps' : 'Tools'} description={apps ? 'Manage Visual Studio Code and iTerm2.' :
      'Find the tools installed on this Mac and manage available versions.'}>
      <Button id={apps ? 'app-detect' : 'detect'} disabled={busy} onClick={check}>Check for updates</Button>
    </Header>
    <output id={apps ? 'app-message' : 'tool-message'} aria-live="polite">{message}</output>
    <div className="software-list" id={apps ? 'app-list' : 'tool-list'}>
      {items?.map(item => <article key={item.id} className="software-row">
        <div><strong>{item.name}</strong><small>{item.about}</small></div>
        <div title={item.location}>
          <span>{item.installed === null ? 'Could not detect' : item.installed ? (item.version || 'Installed') : 'Not detected'}</span>
          {item.updateState === 'available' && <small className="update-available">Update: {item.latest}</small>}
          {item.updateState === 'unknown' && <small>Could not check for updates</small>}
        </div>
        <div className="controls software-actions">
          <InventoryActions item={item} busy={busy} manage={manage} update={update} remove={remove} />
        </div>
      </article>)}
      {!items?.length && <p className="empty">No results yet.</p>}
    </div>
  </section>;
}

function ReleaseFeed({ api, state, onState }) {
  const [url, setUrl] = useState('');
  const [edited, setEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const waiting = useRef(false);
  const status = {
    disabled: 'Add a release feed to check for Dev Studio updates.',
    checking: 'Checking for an update…',
    current: 'Dev Studio is up to date.',
    available: 'Version ' + state?.version + ' is available.',
    error: state?.message
  };
  return <>
    <section>
      <h2>Dev Studio</h2>
      {state && <p id="update-version">Installed version {state.installed}</p>}
      <output id="update-message" aria-live="polite">{message || (status[state?.state] ?? '') +
        (state?.checkedAt ? ' Checked ' + new Date(state.checkedAt).toLocaleString() + '.' : '')}</output>
      {state?.state === 'available' && <Button className="primary" onClick={() => void api.download().catch(error => setMessage(cleanError(error)))}>Open download</Button>}
    </section>
    <Disclosure label="Dev Studio release feed">
      <form onSubmit={async event => {
        event.preventDefault();
        if (waiting.current) return;
        waiting.current = true;
        setSaving(true);
        setMessage('');
        try {
          onState(await api.configure((edited ? url : (state?.feed ?? '')).trim()));
          setEdited(false);
        } catch (error) {
          setMessage(cleanError(error));
        } finally {
          waiting.current = false;
          setSaving(false);
        }
      }}>
        <label className="field-label" htmlFor="update-url">HTTPS release feed URL</label>
        <div className="controls">
          <Input id="update-url" placeholder="https://example.com/dev-studio-release.json" maxLength={2048}
            value={edited ? url : (state?.feed ?? '')} onValueChange={value => { setUrl(value); setEdited(true); }} />
          <Button type="submit" disabled={saving}>Save feed</Button>
        </div>
      </form>
    </Disclosure>
  </>;
}

function UpdateRow({ label, detail, action, open }) {
  return <div className="update-line">
    <div><strong>{label}</strong><p>{detail}</p></div><Button onClick={open}>{action}</Button>
  </div>;
}

export function SoftwareScreens({ api, page, projects, navigate, openProject, setUpdateCount }) {
  const [software, setSoftware] = useState(null);
  const [release, setRelease] = useState(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState({});
  const [version, setVersion] = useState(null);
  const firstRead = useRef(false);
  const pending = useRef(false);
  const returnFocus = useRef(null);
  const repoUpdates = projects.filter(repo => repo.behind || repo.checkFailed);
  const items = software?.items ?? [];
  const softwareUpdates = items.filter(item => item.updateState === 'available');
  const updateCount = repoUpdates.filter(repo => repo.behind).length + softwareUpdates.length + Number(release?.state === 'available');

  function accept(snapshot) {
    setSoftware(previous => !previous?.checkedAt || snapshot.checkedAt ? snapshot : previous);
  }

  function message(section, text) {
    setMessages(previous => ({ ...previous, [section]: text }));
  }

  useEffect(() => {
    const offSoftware = api.software.onChange(accept);
    const offRelease = api.updates.onChange(setRelease);
    void api.updates.read().then(setRelease).catch(error => message('updates', cleanError(error)));
    return () => { offSoftware?.(); offRelease?.(); };
  }, [api]);

  useEffect(() => {
    if (!['tools', 'apps', 'updates'].includes(page) || firstRead.current) return;
    firstRead.current = true;
    void api.software.read().then(accept).catch(error => {
      firstRead.current = false;
      message(page, cleanError(error));
    });
  }, [api, page]);

  useEffect(() => setUpdateCount(updateCount), [setUpdateCount, updateCount]);

  async function check(section) {
    if (pending.current || version) return;
    pending.current = true;
    setBusy(true);
    message(section, 'Checking for updates…');
    try {
      const tasks = [api.software.check().then(accept)];
      if (section === 'updates') {
        tasks.push(api.updates.check().then(state => { setRelease(state); return state.state === 'error'; }));
        const online = projects.filter(repo => repo.remote).map(repo => repo.directory);
        if (online.length) tasks.push(api.operate('fetch', online).then(results => results.some(result => result.state === 'error')));
      }
      const result = await Promise.allSettled(tasks);
      message(section, result.some(entry => entry.status === 'rejected' || entry.value === true) ?
        'Some updates could not be checked. Try again in a moment.' : 'Update check finished.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function manage(item, trigger) {
    if (pending.current) return;
    returnFocus.current = trigger;
    setVersion({ item, section: page });
  }

  async function applyAction(item, removing) {
    if (pending.current || version) return;
    const section = page;
    pending.current = true;
    setBusy(true);
    message(section, (removing ? 'Removing ' : 'Updating ') + item.name + '…');
    try {
      const updated = removing ? await api.software.remove(item.id, item.location, item.version) :
        await api.software.change(item.id, item.latest.replace(/^v/, ''));
      accept(updated);
      const detected = updated.items.find(entry => entry.id === item.id);
      if (removing && detected?.installed) {
        message(section, 'Removed the selected installation. Dev Studio still detects ' + item.name + '.');
      } else {
        message(section, item.name + (removing ? ' removed.' : ' updated.'));
      }
    } catch (error) {
      message(section, cleanError(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <>
    {['tools', 'apps'].map(section => <Inventory key={section} apps={section === 'apps'}
      items={page === section ? items.filter(item => item.category === (section === 'apps' ? 'app' : 'tool')) : null}
      busy={busy} message={messages[section]} check={() => void check(section)} manage={manage} update={item => void applyAction(item, false)} remove={item => void applyAction(item, true)} />)}
    <section id="updates" className="pane" aria-labelledby="update-title" hidden={page !== 'updates'}>
      <Header id="update-title" title="Updates" description="See what’s new across your projects, tools, and apps.">
        <Button id="update-check" disabled={busy} onClick={() => void check('updates')}>Check now</Button>
      </Header>
      <output id="updates-status" aria-live="polite">{messages.updates}</output>
      <div className="update-groups">
        <section><h2>Projects</h2><div id="repo-updates">
          {repoUpdates.map(repo => <UpdateRow key={repo.directory} label={repo.name}
            detail={repo.checkFailed ? 'The last online check failed.' : repo.behind + (repo.behind === 1 ? ' change to review.' : ' changes to review.')}
            action="View project" open={() => openProject(repo.directory)} />)}
          {!repoUpdates.length && <p>No new project changes found.</p>}
        </div></section>
        <section><h2>Tools and apps</h2><div id="software-updates">
          {softwareUpdates.map(item => <UpdateRow key={item.id} label={item.name} detail={'Version ' + item.latest + ' is available.'}
            action="See versions" open={() => navigate(item.category === 'app' ? 'apps' : 'tools')} />)}
          {!softwareUpdates.length && <p>{!software?.checkedAt ? 'Updates haven’t been checked yet.' :
            items.some(item => item.updateState === 'unknown') ? 'No confirmed updates. Some sources couldn’t be checked.' :
              'Your detected tools and apps are up to date.'}</p>}
        </div></section>
        <ReleaseFeed api={api.updates} state={release} onState={setRelease} />
      </div>
    </section>
    {version && <VersionDialog key={version.item.id} item={version.item} api={api.software} returnFocus={returnFocus}
      onClose={() => setVersion(null)} onChanged={snapshot => {
        accept(snapshot);
        message(version.section, version.item.name + ' version change completed.' +
          (snapshot.change?.backup ? ' Backup: ' + snapshot.change.backup : ''));
      }} />}
  </>;
}
