import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@base-ui/react/button';
import { Bell, BookOpen, Folders, Hexagon, LayoutGrid, Settings, Terminal, Wrench } from 'lucide-react';
import { Header } from './ui.jsx';
import { AppearanceSettings } from './appearance/settings.jsx';
import { ProjectFolderSettings } from './projects/settings.jsx';
import { ProjectsScreen } from './projects/screen.jsx';
import { NodeScreen } from './node/screen.jsx';
import { ShellScreen } from './shell/screen.jsx';
import { KnowledgeScreen } from './knowledge/screen.jsx';
import { SoftwareScreens } from './software/screens.jsx';

const navGroups = [
  [['repositories', 'Projects', Folders], ['updates', 'Updates', Bell], ['knowledge', 'Knowledge', BookOpen]],
  [['tools', 'Tools', Wrench], ['apps', 'Apps', LayoutGrid], ['node', 'Node.js', Hexagon], ['shell', 'Terminal setup', Terminal]],
  [['settings', 'Settings', Settings]]
];

function Sidebar({ page, navigate, updates }) {
  return <aside className="sidebar">
    <div className="brand" role="img" aria-label="Dev Studio">
      <svg viewBox="0 0 32 32" width="30" height="30" fill="none" aria-hidden="true">
        <path d="M5 10 16 4l11 6-11 6z" fill="currentColor" />
        <path d="m5 15 11 6 11-6M5 20l11 6 11-6" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
    <nav aria-label="Workspace">
      {navGroups.map((group, index) => <div key={group[0][0]} className={'nav-group' + (index ? ' nav-secondary' : '')}>
        {group.map(([id, label, Icon]) => <Button key={id} data-page={id} aria-current={page === id ? 'page' : undefined}
          onClick={() => navigate(id)}>
          <Icon className="nav-icon" size={19} aria-hidden="true" /><span>{label}</span>
          {id === 'updates' && updates > 0 && <b id="update-count" aria-label={updates + (updates === 1 ? ' update' : ' updates')}>{updates > 99 ? '99+' : updates}</b>}
        </Button>)}
      </div>)}
    </nav>
  </aside>;
}

function App({ api }) {
  const [page, setPage] = useState('repositories');
  const [snapshot, setSnapshot] = useState(null);
  const [shellDirty, setShellDirty] = useState(false);
  const [updates, setUpdates] = useState(0);
  const [filter, setFilter] = useState(null);

  function navigate(next) {
    window.scrollTo(0, 0);
    setPage(next);
  }

  return <>
    <a className="skip-content" href="#workspace">Skip to content</a>
    <Sidebar page={page} navigate={navigate} updates={updates} />
    <main id="workspace" tabIndex={-1}>
      <section id="repositories" className="pane" aria-labelledby="repo-title" hidden={page !== 'repositories'}>
        <ProjectsScreen active={page === 'repositories'} api={api} onSnapshot={setSnapshot} filter={filter} openFolders={() => navigate('settings')} />
      </section>
      <section id="knowledge" className="pane" aria-labelledby="knowledge-title" hidden={page !== 'knowledge'}>
        <KnowledgeScreen api={api.knowledge} repos={snapshot?.repos ?? []} active={page === 'knowledge'}
          openProjects={() => navigate('repositories')} openFolders={() => navigate('settings')} />
      </section>
      <SoftwareScreens api={api} shellDirty={shellDirty} page={page} projects={snapshot?.repos ?? []} projectsReady={Boolean(snapshot)}
        openProject={directory => { navigate('repositories'); setFilter({ directory }); }} setUpdateCount={setUpdates} />
      <section id="node" className="pane" aria-labelledby="node-title" hidden={page !== 'node'}>
        <NodeScreen active={page === 'node'} api={api} />
      </section>
      <section id="shell" className="pane" aria-labelledby="shell-title" hidden={page !== 'shell'}>
        <ShellScreen onDirtyChange={setShellDirty} active={page === 'shell'} api={api} />
      </section>
      <section id="settings" className="pane" aria-labelledby="settings-title" hidden={page !== 'settings'}>
        <Header id="settings-title" title="Settings" />
        <ProjectFolderSettings api={api.projectFolders} snapshot={snapshot} />
        <AppearanceSettings api={api.appearance} />
      </section>
    </main>
  </>;
}

createRoot(document.getElementById('desktop-root')).render(<App api={window.studio} />);
