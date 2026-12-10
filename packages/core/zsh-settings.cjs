const definitions = {
  theme: { variable: 'ZSH_THEME', pattern: /^([ \t]*ZSH_THEME=)(?:"([\w./-]*)"|'([\w./-]*)'|([\w./-]*))([ \t]*(?:#.*)?)$/ },
  plugins: { variable: 'plugins', pattern: /^([ \t]*plugins=\()([ \t\w.-]*)(\)[ \t]*(?:#.*)?)$/ },
  historySize: { variable: 'HISTSIZE', pattern: /^([ \t]*(?:export[ \t]+)?HISTSIZE=)(\d+)([ \t]*(?:#.*)?)$/ },
  saveHistory: { variable: 'SAVEHIST', pattern: /^([ \t]*(?:export[ \t]+)?SAVEHIST=)(\d+)([ \t]*(?:#.*)?)$/ }
};

function locate(lines, { variable, pattern }) {
  const candidates = lines.map((line, index) => ({ index, match: line.match(pattern), line }))
    .filter(({ line }) => new RegExp('^\\s*(?:export\\s+)?' + variable + '\\s*=').test(line));
  return candidates.length === 1 && candidates[0].match ? candidates[0] : null;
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
      lines[found.index] = match[1] + value + match[3];
    }
  }
  return lines.join(eol);
}

module.exports = { readSettings, applySettings };
