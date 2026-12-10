const themes = Object.freeze(['system', 'light', 'dark']);
const palettes = Object.freeze([
  { id: 'graphite', name: 'Graphite' },
  { id: 'midnight', name: 'Midnight' },
  { id: 'pine', name: 'Pine' },
  { id: 'plum', name: 'Plum' },
  { id: 'ember', name: 'Ember' },
  { id: 'deep-teal', name: 'Deep Teal' }
]);
const defaults = Object.freeze({ theme: 'system', palette: 'plum' });

function valid(field, value) {
  return field === 'theme' ? themes.includes(value) : palettes.some(palette => palette.id === value);
}

function normalizeAppearance(value) {
  return Object.fromEntries(Object.entries(defaults).map(([field, fallback]) => [
    field, valid(field, value?.[field]) ? value[field] : fallback
  ]));
}

function patchAppearance(current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid appearance setting.');
  const fields = Object.keys(patch);
  if (!fields.length || fields.some(field => !Object.hasOwn(defaults, field) || !valid(field, patch[field]))) {
    throw new Error('Choose a supported theme or color palette.');
  }
  return { ...normalizeAppearance(current), ...patch };
}

module.exports = { defaults, normalizeAppearance, palettes, patchAppearance };
