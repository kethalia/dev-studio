import { useEffect, useRef, useState } from 'react';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { defaults, palettes } from '../../../packages/core/appearance.cjs';

const modes = [
  { id: 'system', name: 'System', icon: Monitor },
  { id: 'light', name: 'Light', icon: Sun },
  { id: 'dark', name: 'Dark', icon: Moon }
];

function applyAppearance({ theme, palette }) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.palette = palette;
}

export function AppearanceSettings({ api }) {
  const [settings, setSettings] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    api.read().then(saved => {
      if (!active) return;
      applyAppearance(saved);
      setSettings(saved);
      setReady(true);
    }).catch(() => {
      if (active) setNotice('Could not load appearance settings. Reopen Dev Studio to try again.');
    });
    return () => { active = false; };
  }, [api]);

  async function change(field, value) {
    if (!ready || !value || settings[field] === value || pending.current) return;
    pending.current = true;
    const previous = settings;
    const next = { ...previous, [field]: value };
    setSettings(next);
    applyAppearance(next);
    setSaving(true);
    setNotice('');
    try {
      const saved = await api.write({ [field]: value });
      setSettings(saved);
      applyAppearance(saved);
    } catch {
      setSettings(previous);
      applyAppearance(previous);
      setNotice('Could not save your appearance settings. Your previous choice was restored.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return <>
    <header className="page-heading"><div><h1 id="settings-title">Settings</h1></div></header>
    <section className="appearance-panel" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <div className="appearance-section">
        <div><h3 id="theme-heading">Theme</h3><p>System follows your Mac’s appearance.</p></div>
        <ToggleGroup aria-labelledby="theme-heading" value={[settings.theme]}
          onValueChange={([value]) => void change('theme', value)} disabled={!ready || saving} className="theme-mode-group">
          {modes.map(({ id, name, icon: Icon }) => <Toggle key={id} value={id} className="with-icon theme-mode">
            <Icon size={16} aria-hidden="true" />{name}
          </Toggle>)}
        </ToggleGroup>
      </div>
      <div className="appearance-section">
        <div><h3 id="palette-heading">Color palette</h3><p>Choose the colors Dev Studio uses in either theme.</p></div>
        <ToggleGroup aria-labelledby="palette-heading" value={[settings.palette]}
          onValueChange={([value]) => void change('palette', value)} disabled={!ready || saving} className="palette-options">
          {palettes.map(({ id, name }) => <Toggle key={id} value={id} className="palette-option">
            <span className="palette-preview" data-palette={id} aria-hidden="true">
              <span className="preview-rail" /><span className="preview-content"><span /><i /></span>
            </span>
            <span className="palette-label">{name}{settings.palette === id && <Check size={15} aria-hidden="true" />}</span>
          </Toggle>)}
        </ToggleGroup>
      </div>
      <output className="appearance-message" aria-live="polite">{notice}</output>
    </section>
  </>;
}
