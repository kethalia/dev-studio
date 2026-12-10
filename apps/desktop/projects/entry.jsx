import { createRoot } from 'react-dom/client';
import { ProjectsScreen } from './screen.jsx';
import { AppearanceSettings } from '../appearance/settings.jsx';

function publish(snapshot) {
  window.projectSnapshot = snapshot;
  const location = document.getElementById('location');
  if (location && snapshot.root) location.title = snapshot.root;
  document.dispatchEvent(new CustomEvent('projects:status', { detail: snapshot }));
}

createRoot(document.getElementById('repositories')).render(<ProjectsScreen api={window.studio} onSnapshot={publish} />);

createRoot(document.getElementById('settings')).render(<AppearanceSettings api={window.studio.appearance} />);
