import { useState } from 'react';
import { Button } from '@base-ui/react/button';
import { FolderPlus } from 'lucide-react';
import { Action, cleanError } from '../ui.jsx';

export function ProjectFolderSettings({ api, snapshot }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const folders = snapshot?.folders ?? [];

  async function change(action) {
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      setNotice(cleanError(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="appearance-panel project-folder-settings" aria-labelledby="project-folders-title">
    <h2 id="project-folders-title">Project folders</h2>
    <p>Dev Studio looks for Git projects in these folders. You can choose a different folder each time you clone.</p>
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
          <Button disabled={busy} onClick={() => void change(() => api.remove(folder))}
            aria-label={'Remove ' + folder + ' from project folders'}>Remove</Button>
        </div>
      </li>)}
    </ul>}
    {snapshot && !folders.length && <p>Add a folder to start finding projects.</p>}
    <Action icon={FolderPlus} disabled={busy || !snapshot} onClick={() => void change(() => api.add())}>Add folder</Action>
    <output className="appearance-message" aria-live="polite">{notice}</output>
  </section>;
}
