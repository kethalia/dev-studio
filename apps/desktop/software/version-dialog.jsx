import { useEffect, useRef, useState } from 'react';
import { Button } from '@base-ui/react/button';
import { Combobox } from '@base-ui/react/combobox';
import { Dialog } from '@base-ui/react/dialog';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { cleanError, DialogFrame, TooltipLabel } from '../ui.jsx';

function actionLabel(installed, existing, selected) {
  if (!existing) return 'Install';
  if (!selected) return 'Change version';
  if (selected === installed) return 'Installed';
  if (selected === 'latest') return 'Upgrade';
  if (!installed) return 'Change version';
  return selected.localeCompare(installed, 'en', { numeric: true }) < 0 ? 'Downgrade' : 'Upgrade';
}

export function installerNote(item) {
  switch (item.manager) {
    case 'desktop-app': return item.installed ? 'Quit the app first. Dev Studio saves a backup before replacing this copy.' :
      'Dev Studio verifies the publisher signature and installs the app in your home Applications folder.';
    case 'node': return 'nvm will install this version and make it the default for new terminals.';
    case 'corepack': return 'Changes the default Yarn version. Projects can still choose their own version.';
    case 'brew-alternative': return 'Homebrew installs another copy. Your terminal may still use the system version.';
    case 'formula': return 'Homebrew manages this tool. Older releases can take longer or fail to build on this Mac.';
    case 'npm': return 'npm will change the globally installed version.';
    default: return 'Dev Studio uses the existing installer to change versions.';
  }
}

export function VersionDialog({ item, api, onClose, onChanged, returnFocus }) {
  const [open, setOpen] = useState(true);
  const [values, setValues] = useState([]);
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const inputRef = useRef(null);
  const retryRef = useRef(null);
  const isBrew = item.manager === 'formula' || item.manager === 'brew-alternative';
  const installed = item.version?.match(/\d+\.\d+(?:\.\d+)?/)?.[0];
  const [attempt, setAttempt] = useState(0);
  const note = installerNote(item);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.versions(item.id, item.manager).catch(() => {
      if (active && isBrew) setError('Older versions couldn’t be loaded. You can still choose the latest Homebrew release.');
      return [];
    }).then(releases => {
      if (!active) return;
      const options = [...new Set(isBrew ? ['latest', ...releases] : releases)].map(version => ({
        version, label: version === 'latest' ? 'Latest available from Homebrew' : version
      }));
      setValues(options);
      const current = options.find(option => option.version === installed) ?? null;
      setPicked(current);
      setQuery(current?.label ?? '');
      setLoading(false);
      if (!options.length || attempt) requestAnimationFrame(() => {
        if (active) (options.length ? inputRef.current : retryRef.current)?.focus();
      });
    });
    return () => { active = false; };
  }, [api, installed, isBrew, item.id, item.manager, attempt]);

  const selected = picked?.label === query ? picked.version : null;
  const unavailable = !loading && !values.length;
  const canChange = Boolean(!busy && !loading && selected && selected !== installed);

  async function change() {
    if (!canChange || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      onChanged(await api.change(item.id, selected));
      setOpen(false);
    } catch (failure) {
      setError(cleanError(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Dialog.Root open={open} onOpenChange={(next, details) => {
    if (pending.current) details.cancel();
    else setOpen(next);
  }} onOpenChangeComplete={visible => { if (!visible) onClose(); }}>
    <DialogFrame id="version-dialog" title={item.name + ' versions'} busy={busy} initialFocus={inputRef} finalFocus={returnFocus}
      description={item.version ? 'Installed: ' + item.version : 'No installed version found.'}>
      {!unavailable && <Combobox.Root items={values} itemToStringValue={item => item.version} value={picked} inputValue={query} autoHighlight
        onInputValueChange={setQuery} onValueChange={value => { setPicked(value); setQuery(value?.label ?? ''); }}>
        <label className="field-label" htmlFor="version-search">Choose a version</label>
        <Combobox.InputGroup className="version-combobox">
          <Search size={16} aria-hidden="true" />
          <Combobox.Input id="version-search" ref={inputRef} readOnly={busy || loading || !values.length}
            placeholder={loading ? 'Loading versions…' : 'Search versions'} />
          <TooltipLabel label="Show available versions"><Combobox.Trigger className="icon-button" disabled={busy || loading || !values.length}
            aria-label="Show available versions">
            <ChevronsUpDown size={16} aria-hidden="true" />
          </Combobox.Trigger></TooltipLabel>
        </Combobox.InputGroup>
        <Combobox.Portal>
          <Combobox.Positioner className="combobox-positioner" sideOffset={5} align="start">
            <Combobox.Popup className="combobox-popup">
              <Combobox.Empty className="combobox-empty">No versions match your search.</Combobox.Empty>
              <Combobox.List className="combobox-list">
                {option => <Combobox.Item key={option.version} value={option} className="combobox-item">
                  <Combobox.ItemIndicator className="combobox-indicator"><Check size={14} aria-hidden="true" /></Combobox.ItemIndicator>
                  <span>{option.label}</span>{option.version === installed && <small>Installed</small>}
                </Combobox.Item>}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>}
      <output className="version-message" aria-live="polite">
        {busy ? 'Changing ' + item.name + '…' : loading ? 'Looking for available versions…' :
          unavailable ? 'Couldn’t load versions. Check your connection and try again.' : note}
      </output>
      {error && <p role="alert" className="failed">{error}</p>}
      {item.location && <small className="version-location">{item.location}</small>}
      <div className="controls dialog-actions">
        <Dialog.Close id="version-close" disabled={busy}>Close</Dialog.Close>
        {unavailable ? <Button ref={retryRef} className="primary" onClick={() => { setError(''); setAttempt(n => n + 1); }}>Retry</Button> :
        <Button type="button" className="primary" id="version-confirm" disabled={!canChange} onClick={() => void change()}>
          {canChange && item.manager === 'node' ? 'Install and make default' : actionLabel(installed, item.installed, selected)}
        </Button>}
      </div>
    </DialogFrame>
  </Dialog.Root>;
}
