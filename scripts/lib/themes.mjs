import { readFileSync } from 'node:fs';

export function loadThemes(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const themes = raw.themes ?? raw;
  if (!Array.isArray(themes) || themes.length === 0) {
    throw new Error(`No themes found in ${path}. Expected { "themes": [ { id, label, patterns } ] }.`);
  }
  return themes.map((theme) => {
    if (!theme.id || !Array.isArray(theme.patterns)) {
      throw new Error(`Theme ${JSON.stringify(theme.id ?? theme)} needs an id and a patterns array.`);
    }
    return {
      id: theme.id,
      label: theme.label ?? theme.id,
      severity: theme.severity ?? 'unclassified',
      matchers: theme.patterns.map((pattern) => new RegExp(pattern, 'i')),
    };
  });
}

export function classify(prose, themes) {
  const hits = [];
  for (const theme of themes) {
    if (theme.matchers.some((matcher) => matcher.test(prose))) hits.push(theme.id);
  }
  return hits;
}
