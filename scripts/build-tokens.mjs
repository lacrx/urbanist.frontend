// Builds sites/<id>/theme.css, token-manifest.json and TOKENS.md from
// sites/<id>/tokens. With --check, builds into memory and exits 1 if any
// committed file differs, so CI catches a token edit without its rebuild.
import { readdirSync, existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { build, writeIndex } from '@lacrx/design-system';

const check = process.argv.includes('--check');

// Yields [fg, bg] token paths from every com.lacrx.contrast declaration.
function declaredPairs(site) {
  const dir = join('sites', site, 'tokens');
  const pairs = [];
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    const on = node.$extensions?.['com.lacrx.contrast']?.on;
    if (on) for (const bg of [on].flat()) pairs.push([path.join('.'), bg]);
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith('$')) walk(child, [...path, key]);
    }
  };
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    walk(JSON.parse(readFileSync(join(dir, file), 'utf8')), []);
  }
  return pairs;
}

function renderManifest(css, site) {
  const tokens = {};
  const varRegex = /\s+--([\w-]+):\s*(.+?);/g;
  let match;

  while ((match = varRegex.exec(css)) !== null) {
    const name = `--${match[1]}`;
    const raw = match[2].trim();
    tokens[name] = { raw };
  }

  const aliasStart = css.indexOf('/* Legacy aliases');
  for (const [name, entry] of Object.entries(tokens)) {
    const varMatch = entry.raw.match(/^var\((--[\w-]+)\)/);
    if (varMatch) {
      entry.references = varMatch[1];
      const pos = css.indexOf(`${name}:`);
      entry.layer = pos > aliasStart && aliasStart !== -1 ? 'alias' : 'semantic';
    } else {
      entry.references = null;
      entry.layer = 'primitive';
    }
  }

  function resolveToFinal(name, depth = 0) {
    if (depth > 10) return null;
    const entry = tokens[name];
    if (!entry) return null;
    if (!entry.references) return entry.raw;
    return resolveToFinal(entry.references, depth + 1);
  }

  const resolved = {};
  for (const name of Object.keys(tokens)) {
    resolved[name] = resolveToFinal(name) || tokens[name].raw;
  }

  for (const [name, entry] of Object.entries(tokens)) {
    entry.resolved = resolved[name];
    entry.value = entry.raw;
    delete entry.raw;
  }

  // The pairs are the ones the tokens declare, the same list contrast:tokens checks.
  const contrastPairs = [];
  for (const [fgPath, bgPath] of declaredPairs(site)) {
    const fg = `--${fgPath.replaceAll('.', '-')}`;
    const bg = `--${bgPath.replaceAll('.', '-')}`;
    if (tokens[fg] && tokens[bg]) {
      contrastPairs.push({ fg, bg, fgHex: tokens[fg].resolved, bgHex: tokens[bg].resolved });
    }
  }

  // No timestamp: the file changes only when the tokens do.
  const manifest = { tokens, contrastPairs, site };
  return JSON.stringify(manifest, null, 2) + '\n';
}

const sitesDir = join(process.cwd(), 'sites');
const sites = readdirSync(sitesDir).filter((name) => {
  const tokensDir = join(sitesDir, name, 'tokens');
  return existsSync(tokensDir);
});

if (sites.length === 0) {
  console.log('No sites with tokens/ directories found.');
  process.exit(0);
}

const stale = [];

for (const site of sites) {
  console.log(`\nBuilding tokens for ${site}...`);
  const siteDir = join(sitesDir, site);
  const tmp = mkdtempSync(join(tmpdir(), `tokens-${site}-`));

  try {
    await build({ source: join(siteDir, 'tokens'), output: tmp, filename: 'theme.css' });
    let css = readFileSync(join(tmp, 'theme.css'), 'utf8');

    const aliasPath = join(siteDir, 'aliases.json');
    if (existsSync(aliasPath)) {
      const aliases = Object.entries(JSON.parse(readFileSync(aliasPath, 'utf8'))).filter(([o, n]) => o !== n);
      const aliasLines = aliases.map(([oldName, newName]) => `  --${oldName}: var(--${newName});`).join('\n');
      css = css.replace(/\}(\s*)$/, `\n  /* Legacy aliases (remove after migration) */\n${aliasLines}\n}$1`);
      console.log(`  Added ${aliases.length} legacy aliases`);
    }

    writeIndex({ source: join(siteDir, 'tokens'), output: join(tmp, 'TOKENS.md') });

    const outputs = {
      'theme.css': css,
      'token-manifest.json': renderManifest(css, site),
      'TOKENS.md': readFileSync(join(tmp, 'TOKENS.md'), 'utf8'),
    };

    for (const [name, content] of Object.entries(outputs)) {
      const target = join(siteDir, name);
      if (check) {
        if (!existsSync(target) || readFileSync(target, 'utf8') !== content) stale.push(target);
      } else {
        writeFileSync(target, content);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (stale.length) {
  console.error(`\nStale token output. Run npm run build:tokens and commit:\n  ${stale.join('\n  ')}`);
  process.exit(1);
}

console.log(`\nDone. ${check ? 'Checked' : 'Built'} tokens for: ${sites.join(', ')}`);
