import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { TriangleAlert, CircleCheck, CircleArrowUp, Download, Ellipsis, FileCode2, History, RefreshCw, SquareTerminal, Trash2 } from 'lucide-react';
import { Input } from '@base-ui/react/input';
import { cleanError, Confirm, Disclosure, Feedback, Header, TooltipLabel } from '../ui.jsx';
import { VersionDialog, installerNote } from './version-dialog.jsx';

function Removal({ item, busy, remove, actions }) {
  const trigger = useRef(null);
  const label = 'More actions for ' + item.name;
  const trash = ['trash', 'bun-files', 'nvm-files'].includes(item.removal);
  const action = trash ? 'Move to Trash' : item.removal === 'corepack' ? 'Disable Yarn' : 'Uninstall';
  const description = {
    'nvm-files': 'Only the nvm script moves to Trash. Installed Node.js versions and shortcuts stay on disk.',
    trash: 'Quit the app first. You can put it back until you empty the Trash.',
    'bun-files': 'The Bun executable will move to Trash.',
    corepack: 'This disables the Yarn shortcuts managed by Corepack.',
    node: 'This removes the installed version through nvm. You may need to choose a new default for new terminals.',
    cask: 'Quit the app first. Homebrew will uninstall this copy.',
    formula: 'Homebrew will uninstall this tool.',
    npm: 'npm will remove this globally installed package.'
  }[item.removal];
  return <Confirm title={trash ? 'Move ' + item.name + ' to Trash?' : action === 'Uninstall' ? 'Uninstall ' + item.name + '?' : 'Disable Yarn?'}
    action={action} description={description} confirm={() => remove(item)} destructive
    finalFocus={() => trigger.current?.isConnected && !trigger.current.disabled ? trigger.current : actions.current}
    renderTrigger={open => <Menu.Root>
      <TooltipLabel label={label}>
        <Menu.Trigger ref={trigger} className="icon-button" disabled={busy} aria-label={label}>
          <Ellipsis size={17} aria-hidden="true" />
        </Menu.Trigger>
      </TooltipLabel>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} className="software-menu">
          <Menu.Popup>
            <small>{item.location || item.name}</small>
            <Menu.Item disabled={!item.removal} onClick={open}>
              <Trash2 size={15} aria-hidden="true" />{item.removal ? action + '…' : 'Dev Studio can’t remove this copy'}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>}>
    <div className="path-preview">{[item.location, item.version].filter(Boolean).join(' · ')}</div>
  </Confirm>;
}

function InventoryActions({ item, busy, manage, update, remove }) {
  const actions = useRef(null);
  const name = item.name;
  const canUpdate = item.manager && item.manager !== 'brew-alternative' && item.updateState === 'available' && item.latest;
  return <div className="controls software-actions" role="group" tabIndex={-1} ref={actions} aria-label={name + ' actions'}>
    {item.manager ? <Button disabled={busy} aria-label={item.installed ? 'Manage ' + name + ' versions' : 'Install ' + name}
      className={item.installed ? '' : 'primary'} onClick={event => manage(item, event.currentTarget)}>
      {item.installed ? <><History size={15} aria-hidden="true" /> Versions…</> : 'Install…'}
    </Button> : <small>{item.installed ? 'Managed elsewhere' : 'Installer unavailable'}</small>}
    {canUpdate && <Confirm trigger="Update…" className="primary" aria-label={'Update ' + name}
      finalFocus={actions} title={'Update ' + name + ' to ' + item.latest + '?'} description={installerNote(item)}
      action={item.manager === 'node' ? 'Update and make default' : 'Update'} disabled={busy} confirm={() => update(item)}>
      <div className="path-preview">{item.location}<strong>{item.version} → {item.latest}</strong></div>
    </Confirm>}
    {item.installed && <Removal actions={actions} item={item} busy={busy} remove={remove} />}
  </div>;
}

function VersionStatus({ item }) {
  if (!item.installed) return <span>{item.installed === null ? 'Could not detect' : 'Not detected'}</span>;
  if (item.updateState === 'available') return <span className="incoming"><CircleArrowUp size={15} />Update available</span>;
  if (item.updateState === 'current') return <span className="current"><CircleCheck size={15} />Up to date</span>;
  return item.updateState === 'unknown' ? <span className="attention"><TriangleAlert size={15} />Check failed</span> : <span>Not checked yet</span>;
}

function Inventory({ apps, items, loading, busy, message, dismiss, check, manage, update, remove }) {
  const count = items?.filter(item => item.updateState === 'available').length;
  const pending = items?.filter(item => item.installed && (!item.updateState || item.updateState === 'unchecked')).length;
  const failed = items?.some(item => item.updateState === 'unknown' || item.installed === null);
  const heading = apps ? 'apps-title' : 'tool-title';
  return <section id={apps ? 'apps' : 'tools'} className="pane" aria-labelledby={heading} hidden={items === null}>
    <Header id={heading} title={apps ? 'Apps' : 'Tools'} description={items?.length ?
      [items.filter(item => item.installed).length + ' installed',
        (count || (!pending && !failed)) && count + (count === 1 ? ' update available' : ' updates available'),
        pending && pending + ' not checked', failed && 'Some checks failed'].filter(Boolean).join(' · ') : undefined}>
      <Button id={apps ? 'app-detect' : 'detect'} disabled={busy} onClick={check}><RefreshCw size={15} />Check for updates</Button>
    </Header>
    <Feedback id={apps ? 'app-message' : 'tool-message'} {...message} dismiss={dismiss} />
    <div className="software-list" id={apps ? 'app-list' : 'tool-list'}>
      {items?.map(item => {
        const Icon = item.id === 'vscode' ? FileCode2 : SquareTerminal;
        return <article key={item.id} className="software-row">
          {apps && <span className={'app-symbol ' + item.id}><Icon size={34} aria-hidden="true" /></span>}
          <div className="software-name"><h2>{item.name}</h2><p>{item.about}</p></div>
          <div className="software-status"><VersionStatus item={item} /></div>
          <div className="software-version">{item.installed && <>{apps && item.version && <span>Installed · </span>}{item.version || 'Installed'}
            {item.updateState === 'available' && <strong> → {item.latest}</strong>}</>}</div>
          <InventoryActions item={item} busy={busy} manage={manage} update={update} remove={remove} />
        </article>;
      })}
      {!items?.length && <p className="empty" role="status">{loading ? 'Checking what’s installed…' :
        'No inventory available. Check for updates to try again.'}</p>}
    </div>
  </section>;
}

function ReleaseFeed({ api, state, onState, dirty, busy }) {
  const [url, setUrl] = useState('');
  const [edited, setEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const status = state?.state ?? 'checking';
  const version = state?.version;
  const locked = saving || ['checking', 'downloading', 'verifying', 'ready', 'restarting'].includes(status);
  const ready = status === 'ready';
  const failed = ['failed', 'blocked', 'error'].includes(status);
  const titles = {
    managed: 'Your organization manages Dev Studio updates.',
    disabled: 'Automatic checks are off.',
    checking: 'Checking for an update…',
    current: 'Dev Studio is up to date.',
    available: 'Version ' + version + ' is available.',
    blocked: 'Update installation is blocked.',
    error: 'Couldn’t check for updates.',
    downloading: 'Downloading version ' + version + '…',
    verifying: 'Verifying the download and publisher…',
    failed: 'Couldn’t prepare version ' + version + '.',
    ready: 'Version ' + version + ' is verified and ready.',
    restarting: 'Restarting Dev Studio…'
  };

  async function save(feed) {
    if (locked) return;
    setSaving(true);
    setMessage('');
    try {
      onState(await api.configure(feed));
      setEdited(false);
    } catch (error) {
      setMessage(cleanError(error));
    } finally {
      setSaving(false);
    }
  }

  async function run(action) {
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(cleanError(error));
    }
  }

  return <section className="self-update">
    <div className="self-update-heading">
      <h2>Dev Studio</h2>
      {state?.installed && <span id="update-version">Installed {state.installed}</span>}
    </div>
    <div className="self-update-body">
      <div>
        <output id="update-message" aria-live="polite">
          {ready && <CircleCheck size={16} aria-hidden="true" />}{titles[status]}
        </output>
        {status === 'available' && <p>{state.installOnQuit ?
          'We’ll verify the download and install it when you quit Dev Studio.' :
          'We’ll check the publisher and download. Choose when to restart to install it.'}</p>}
        {ready && <p>{dirty ? 'Save or discard your edits in Terminal setup before restarting.' :
          busy ? 'Wait for the current task to finish.' : state.installOnQuit ?
            'Restart now or let the update install the next time you quit.' :
            'Restart here to install. Quitting without restarting discards this download.'}</p>}
        {status === 'current' && state.checkedAt && <p>Checked {new Date(state.checkedAt).toLocaleString()}.</p>}
        {status === 'downloading' && <div className="controls download-progress">
          <progress aria-label="Download progress" max={state.total || 1} value={state.total ? state.received : undefined} />
          <small>{state.total ? Math.min(100, Math.floor(100 * state.received / state.total)) + '%' :
            Math.floor((state.received || 0) / 1000000) + ' MB'}</small>
        </div>}
        {(message || state?.message) && <p className="release-error" role="alert">{message || state.message}</p>}
      </div>
      {['available', 'failed'].includes(status) &&
        <Button className="primary" onClick={() => void run(api.download)}>
          <Download size={15} aria-hidden="true" />{failed ? 'Retry download' : 'Download update'}
        </Button>}
      {ready && <Confirm className="primary" trigger="Restart to update…" disabled={dirty || busy}
        title={'Install Dev Studio ' + version + '?'} description="Dev Studio will quit, install the verified update and reopen."
        action="Restart and install" confirm={() => void run(api.restart)} />}
      {status === 'disabled' && state.officialFeed &&
        <Button disabled={saving} onClick={() => void save(state.officialFeed)}>Turn on checks</Button>}
    </div>
    {status !== 'managed' && <Disclosure label="Release feed">
      <form onSubmit={event => {
        event.preventDefault();
        void save((edited ? url : (state?.feed ?? '')).trim());
      }}>
        <label className="field-label" htmlFor="update-url">HTTPS release feed URL</label>
        <div className="controls">
          <Input id="update-url" placeholder="https://example.com/release.json" maxLength={2048} disabled={locked}
            value={edited ? url : (state?.feed ?? '')} onValueChange={value => { setUrl(value); setEdited(true); }} />
          <Button type="submit" disabled={locked || !edited}>Save feed</Button>
        </div>
        <p>Use a trusted source. Only release information is checked automatically.</p>
        <div className="controls">
          {state?.officialFeed && state.feed !== state.officialFeed &&
            <Button className="quiet" disabled={locked} onClick={() => void save(state.officialFeed)}>Use GitHub releases</Button>}
          {state?.feed && <Button className="quiet" disabled={locked} onClick={() => void save('')}>Turn off checks</Button>}
        </div>
      </form>
    </Disclosure>}
  </section>;
}

function UpdateRow({ label, detail, action, open, disabled }) {
  return <div className="update-line">
    <div><strong>{label}</strong><p>{detail}</p></div><Button aria-label={action + ' · ' + label} disabled={disabled} onClick={open}>{action}</Button>
  </div>;
}

export function SoftwareScreens({ api, page, projects, projectsReady, openProject, setUpdateCount, shellDirty }) {
  const [loading, setLoading] = useState(false);
  const [software, setSoftware] = useState(null);
  const [release, setRelease] = useState(null);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState({});
  const [version, setVersion] = useState(null);
  const firstRead = useRef(false);
  const pending = useRef(false);
  const returnFocus = useRef(null);
  const repoUpdates = projects.filter(repo => repo.behind);
  const failures = projects.filter(repo => repo.checkFailed && !repo.behind);
  const items = software?.items ?? [];
  const softwareUpdates = items.filter(item => item.updateState === 'available');
  const unchecked = items.filter(item => item.updateState === 'unknown' || item.installed === null);
  const showReleaseFirst = !['managed', 'disabled', 'current'].includes(release?.state);
  const checkIssues = projects.filter(repo => repo.checkFailed).length + unchecked.length;
  const updateCount = repoUpdates.length + softwareUpdates.length + Number(Boolean(release?.available));

  function accept(snapshot) {
    setSoftware(previous => !previous?.checkedAt || snapshot.checkedAt ? snapshot : previous);
  }

  function message(section, text, kind) {
    setMessages(previous => ({ ...previous, [section]: { children: text, failed: kind === 'error', busy: kind === 'busy' } }));
  }

  useEffect(() => {
    const offSoftware = api.software.onChange(accept);
    const offRelease = api.updates.onChange(setRelease);
    void api.updates.read().then(setRelease).catch(error => setRelease({ state: 'error', message: cleanError(error) }));
    return () => { offSoftware?.(); offRelease?.(); };
  }, [api]);

  useEffect(() => {
    if (!['tools', 'apps', 'updates'].includes(page) || firstRead.current) return;
    firstRead.current = true;
    setLoading(true);
    void api.software.read().then(accept).catch(error => {
      firstRead.current = false;
      message(page, cleanError(error), 'error');
    }).finally(() => setLoading(false));
  }, [api, page]);

  useEffect(() => setUpdateCount(updateCount), [setUpdateCount, updateCount]);

  async function check(section, softwareOnly = false) {
    if (pending.current || version) return;
    pending.current = true;
    setBusy(true);
    message(section, 'Checking for updates…', 'busy');
    try {
      const tasks = [api.software.check().then(snapshot => {
        accept(snapshot);
        return snapshot.items.some(item => item.updateState === 'unknown' || item.installed === null);
      })];
      if (section === 'updates' && !softwareOnly) {
        tasks.push(api.updates.check().then(state => { setRelease(state); return ['error', 'blocked'].includes(state.state); }));
        const online = projects.filter(repo => repo.remote).map(repo => repo.directory);
        if (online.length) tasks.push(api.operate('fetch', online).then(results => results.some(result => result.state === 'error')));
      }
      const result = await Promise.allSettled(tasks);
      const failed = result.some(entry => entry.status === 'rejected' || entry.value === true);
      message(section, failed ? 'Some updates could not be checked. Try again in a moment.' : 'Update check finished.',
        failed ? 'error' : undefined);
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
    message(section, (removing ? 'Removing ' : 'Updating ') + item.name + '…', 'busy');
    try {
      const updated = removing ? await api.software.remove(item.id, item.location, item.version) :
        await api.software.change(item.id, item.latest.replace(/^v/, ''));
      accept(updated);
      const detected = updated.items.find(entry => entry.id === item.id);
      if (removing && detected?.installed) {
        message(section, 'Removed the selected installation. Dev Studio still detects ' + item.name + '.');
      } else {
        message(section, item.name + (removing ? ' removed.' : ' updated.') +
          (updated.change?.backup ? ' Backup: ' + updated.change.backup : ''));
      }
    } catch (error) {
      message(section, cleanError(error), 'error');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const releasePanel = <ReleaseFeed key="release" api={api.updates} state={release} onState={setRelease} dirty={shellDirty} busy={busy} />;
  return <>
    {['tools', 'apps'].map(section => <Inventory key={section} apps={section === 'apps'}
      items={page === section ? items.filter(item => item.category === (section === 'apps' ? 'app' : 'tool')) : null}
      loading={loading} busy={busy} message={messages[section]} dismiss={() => message(section, '')} check={() => void check(section)} manage={manage} update={item => void applyAction(item, false)} remove={item => void applyAction(item, true)} />)}
    <section id="updates" className="pane" aria-labelledby="update-title" hidden={page !== 'updates'}>
      <Header id="update-title" title="Updates" description={<>
        {checkIssues > 0 && <strong className="attention">{checkIssues} {checkIssues === 1 ? 'check failed' : 'checks failed'} · </strong>}
        Software checks run every 6 hours.
      </>}>
        <Button id="update-check" disabled={busy} onClick={() => void check('updates')}><RefreshCw size={15} />Check now</Button>
      </Header>
      <Feedback id="updates-status" {...messages.updates} dismiss={() => message('updates', '')} />
      <div className="update-groups">
        {showReleaseFirst && releasePanel}
        <section><h2>Projects <small>{repoUpdates.length || ''}</small></h2><div id="repo-updates">
          {repoUpdates.map(repo => <UpdateRow key={repo.directory} label={repo.name}
            detail={repo.checkFailed ? 'The last online check failed.' : repo.behind + (repo.behind === 1 ? ' change' : ' changes') +
              (repo.inProgress ? ' · Finish the current Git operation first.' : repo.ahead ? ' · Changes on both branches.' :
                repo.dirty ? ' · Local edits block the download.' : ' ready to download.')}
            action="View project" open={() => openProject(repo.directory)} />)}
          {!repoUpdates.length && <p>{!projectsReady ? 'Waiting for project data. Check Projects for the scan status.' :
            !projects.length ? 'No local projects yet.' : failures.length ? 'Some online checks failed. See below.' :
              !projects.some(repo => repo.remote) ? 'No projects have a linked online branch.' :
                !projects.some(repo => repo.lastCheck) ? 'Choose Check now to look for new changes.' : 'No new changes found in checked projects.'}</p>}
        </div></section>
        <section><h2>Tools and apps <small>{softwareUpdates.length || ''}</small></h2><div id="software-updates">
          {softwareUpdates.map(item => <UpdateRow key={item.id} label={item.name} detail={(item.version ? item.version + ' → ' : 'Available version ') + item.latest}
            action={item.manager ? 'See versions' : 'Managed elsewhere'} disabled={busy || !item.manager}
            open={event => manage(item, event.currentTarget)} />)}
          {!softwareUpdates.length && <p>{loading ? 'Looking for software…' : !software?.checkedAt ? 'Updates haven’t been checked yet.' :
            unchecked.length ? 'No confirmed updates. Some sources couldn’t be checked.' :
              'Your detected tools and apps are up to date.'}</p>}
        </div></section>
        {(failures.length > 0 || unchecked.length > 0) && <section><h2 className="attention">Couldn’t check for updates</h2>
          {unchecked.length > 0 && <div className="update-line">
            <div>{unchecked.map(item => <p key={item.id}><strong>{item.name}</strong> · {item.installed === null ?
              'Couldn’t detect the installed version.' : 'The latest version is unavailable.'}</p>)}</div>
            <Button disabled={busy} onClick={() => void check('updates', true)}>Check software</Button>
          </div>}
          {failures.map(repo => <UpdateRow key={repo.directory} label={repo.name} detail="Check your connection or account access."
            action="View project" open={() => openProject(repo.directory)} />)}
        </section>}
        {!showReleaseFirst && releasePanel}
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
