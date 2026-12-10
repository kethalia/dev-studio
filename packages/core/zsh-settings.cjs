const definitions = {
  theme: { variable: 'ZSH_THEME', pattern: /^([ \t]*ZSH_THEME=)(?:"([\w./-]*)"|'([\w./-]*)'|([\w./-]*))([ \t]*(?:#.*)?)$/ },
  plugins: { variable: 'plugins', pattern: /^([ \t]*plugins=\()([ \t\w.-]*)(\)[ \t]*(?:#.*)?)$/ },
  historySize: { variable: 'HISTSIZE', pattern: /^([ \t]*(?:export[ \t]+)?HISTSIZE=)(\d+)([ \t]*(?:#.*)?)$/ },
  saveHistory: { variable: 'SAVEHIST', pattern: /^([ \t]*(?:export[ \t]+)?SAVEHIST=)(\d+)([ \t]*(?:#.*)?)$/ }
};

function locate(lines, { variable, pattern }) {
  const candidates = lines.map((line, index) => ({ index, match: line.match(pattern), line }))
    .filter(({ line }) => new RegExp('^\\s*(?:export\\s+)?' + variable + '\\s*=').test(line));
  if (candidates.length !== 1) return null;
  const found = candidates[0];
  if (found.match) return found;
  if (variable !== 'plugins' || !/^([ \t]*plugins=\()[ \t]*$/.test(found.line)) return null;

  const start = found.index;
  const close = lines.slice(start + 1).findIndex(line => /^[ \t]*\)[ \t]*(?:#.*)?$/.test(line));
  if (close < 0) return null;
  const end = start + close + 1;
  const body = lines.slice(start + 1, end);
  if (!body.every(line => /^[ \t\w.-]*$/.test(line))) return null;
  return {
    index: start,
    end,
    indent: body.find(line => line.trim())?.match(/^[ \t]*/)?.[0] ?? '  ',
    match: [null, found.line, body.join(' ').trim().replace(/\s+/g, ' '), lines[end]]
  };
}

function readSettings(contents) {
  return Object.fromEntries(Object.entries(definitions).map(([field, definition]) => {
    const found = locate(contents.split(/\r?\n/), definition);
    return [field, found ? (field === 'theme' ? found.match[2] ?? found.match[3] ?? found.match[4] : found.match[2].trim()) : null];
  }));
}

function applySettings(contents, changes) {
  const eol = contents.includes('\r\n') ? '\r\n' : '\n';
  const lines = contents.split(eol);
  for (const [field, definition] of Object.entries(definitions)) {
    if (!Object.hasOwn(changes, field)) continue;
    const value = changes[field];
    const found = locate(lines, definition);
    if (!found || typeof value !== 'string') throw new Error('Edit the custom ' + definition.variable + ' setting in the file preview.');
    const match = found.match;
    if (field === 'theme') {
      if (!/^[\w./-]{0,160}$/.test(value)) throw new Error('Use an Oh My Zsh theme name.');
      lines[found.index] = match[1] + '"' + value + '"' + match[5];
    } else {
      const valid = field === 'plugins' ? /^(?:[\w.-]+(?:[ \t]+[\w.-]+)*)?$/ : /^\d{1,9}$/;
      if (!valid.test(value)) throw new Error('Invalid value for ' + definition.variable + '.');
      if (found.end !== undefined) {
        const plugins = value.split(/\s+/).filter(Boolean).map(plugin => found.indent + plugin);
        lines.splice(found.index + 1, found.end - found.index - 1, ...plugins);
      } else {
        lines[found.index] = match[1] + value + match[3];
      }
    }
  }
  return lines.join(eol);
}

module.exports = { readSettings, applySettings };
