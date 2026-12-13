import { useState } from 'react';
import { Input } from '@base-ui/react/input';
import { Button } from '@base-ui/react/button';
import { FolderPlus } from 'lucide-react';
import { Action, cleanError } from '../ui.jsx';

export function ProjectFolderSettings({ api, snapshot }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [interval, setIntervalDraft] = useState(null);
  const folders = snapshot?.folders ?? [];
  const savedInterval = snapshot?.localRefreshMinutes;
  const displayedInterval = interval ?? savedInterval ?? '';

  function saveInterval(event) {
    event.preventDefault();
    void change(async () => {
      await api.setLocalRefreshMinutes(Number(displayedInterval));
      setIntervalDraft(null);
    }, 'Local check interval saved.');
  }

  async function change(action, success = '') {
    setBusy(true);
    setNotice('');
    try {
      await action();
      setNotice(success);
    } catch (error) {
      setNotice(cleanError(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="appearance-panel project-folder-settings" aria-labelledby="project-folders-title">
    <h2 id="project-folders-title">Project folders</h2>
    <p>Dev Studio looks for Git projects in these folders. Choose a destination each time you clone. Stopping a scan leaves your files on disk.</p>
    {folders.length > 0 && <ul className="project-folder-list">
      {folders.map(folder => <li key={folder}>
        <div className="project-folder-path">
          <strong>{folder}</strong>
          {snapshot.defaultFolder === folder && <small>Default for new clones</small>}
          {snapshot.failures.includes(folder) && <small>Couldn’t read this folder</small>}
        </div>
        <div className="controls wrapped">
          {snapshot.defaultFolder !== folder && <Button disabled={busy} onClick={() => void change(() => api.setDefault(folder))}
            aria-label={'Set default clone folder to ' + folder}>Set as default</Button>}
          <Button disabled={busy} onClick={() => void change(() => api.remove(folder), 'Stopped scanning ' + folder + '. Files remain on disk.')}
            aria-label={'Stop scanning ' + folder}>Stop scanning</Button>
        </div>
      </li>)}
    </ul>}
    {snapshot && !folders.length && <p>Add a folder to start finding projects.</p>}
    <Action icon={FolderPlus} disabled={busy || !snapshot} onClick={() => void change(() => api.add())}>Add folder</Action>
    <form className="appearance-section project-refresh-settings" onSubmit={saveInterval}>
      <div>
        <h3 id="local-refresh-title">Local status checks</h3>
        <p id="local-refresh-help">Choose 1 to 60 minutes between local checks while the window is visible. Watched projects are checked online every 3 minutes while Dev Studio runs.</p>
      </div>
      <div className="controls wrapped">
        <label htmlFor="local-refresh-minutes">Check every</label>
        <Input id="local-refresh-minutes" type="number" min={1} max={60} step={1} required
          disabled={busy || !snapshot} value={displayedInterval} onValueChange={value => { setIntervalDraft(value); setNotice(''); }}
          aria-describedby="local-refresh-help local-refresh-unit" />
        <span id="local-refresh-unit">{Number(displayedInterval) === 1 ? 'minute' : 'minutes'}</span>
        <Button type="submit" disabled={busy || savedInterval === undefined || Number(displayedInterval) === savedInterval}>Save</Button>
      </div>
    </form>
    <output className="appearance-message" aria-live="polite">{notice}</output>
  </section>;
}
