import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@base-ui/react/button';
import { Bell, Folders, GitBranch, Laptop, LayoutGrid, Settings, SquareTerminal, Terminal, Wrench } from 'lucide-react';
import { AppearanceSettings } from './appearance/settings.jsx';
import { ProjectFolderSettings } from './projects/settings.jsx';
import { ProjectsScreen } from './projects/screen.jsx';
import { NodeScreen } from './node/screen.jsx';
import { ShellScreen } from './shell/screen.jsx';
import { SoftwareScreens } from './software/screens.jsx';

const navGroups = [
  [['repositories', 'Projects', Folders], ['updates', 'Updates', Bell]],
  [['tools', 'Tools', Wrench], ['apps', 'Apps', LayoutGrid], ['node', 'Node.js', GitBranch], ['shell', 'Terminal setup', Terminal]],
  [['settings', 'Settings', Settings]]
];

function Sidebar({ page, navigate, updates }) {
  return <aside className="sidebar">
    <div className="brand"><span className="brand-mark"><SquareTerminal size={18} aria-hidden="true" /></span> Dev Studio</div>
    <nav aria-label="Workspace">
      {navGroups.map((group, index) => <div key={group[0][0]} className={'nav-group' + (index ? ' nav-secondary' : '')}>
        {group.map(([id, label, Icon]) => <Button key={id} data-page={id} aria-current={page === id ? 'page' : undefined}
          onClick={() => navigate(id)}>
          <Icon className="nav-icon" size={16} aria-hidden="true" />{label}
          {id === 'updates' && updates > 0 && <b id="update-count" aria-label={updates + ' updates'}>{updates}</b>}
        </Button>)}
      </div>)}
    </nav>
    <div className="location"><Laptop size={14} aria-hidden="true" />On this Mac</div>
  </aside>;
}

function App({ api }) {
  const [page, setPage] = useState('repositories');
  const [snapshot, setSnapshot] = useState(null);
  const [updates, setUpdates] = useState(0);
  const [filter, setFilter] = useState(null);

  function navigate(next) {
    if (next !== page) window.scrollTo(0, 0);
    setPage(next);
  }

  return <>
    <Sidebar page={page} navigate={navigate} updates={updates} />
    <main>
      <section id="repositories" className="pane" aria-labelledby="repo-title" hidden={page !== 'repositories'}>
        <ProjectsScreen api={api} onSnapshot={setSnapshot} filter={filter} openFolders={() => navigate('settings')} />
      </section>
      <SoftwareScreens api={api} page={page} projects={snapshot?.repos ?? []} navigate={navigate}
        openProject={directory => { navigate('repositories'); setFilter({ directory }); }} setUpdateCount={setUpdates} />
      <section id="node" className="pane" aria-labelledby="node-title" hidden={page !== 'node'}>
        <NodeScreen active={page === 'node'} api={api} />
      </section>
      <section id="shell" className="pane" aria-labelledby="shell-title" hidden={page !== 'shell'}>
        <ShellScreen active={page === 'shell'} api={api} />
      </section>
      <section id="settings" className="pane" aria-labelledby="settings-title" hidden={page !== 'settings'}>
        <header className="page-heading"><div><h1 id="settings-title">Settings</h1></div></header>
        <ProjectFolderSettings api={api.projectFolders} snapshot={snapshot} />
        <AppearanceSettings api={api.appearance} />
      </section>
    </main>
  </>;
}

createRoot(document.getElementById('desktop-root')).render(<App api={window.studio} />);
