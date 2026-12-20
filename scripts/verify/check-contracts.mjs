#!/usr/bin/env node
/**
 * Engineering contract guards for Tauri IPC parity, bridge boundaries, and removed 2.x capture APIs.
 *
 * Replaces prose checklist rules in AGENTS.md / development.md with executable checks:
 * 1. Every Tauri command invoked by the frontend bridge is registered in `src-tauri/src/lib.rs`.
 * 2. Every `#[tauri::command]` defined in `src-tauri/src/` is registered in `generate_handler!`.
 * 3. Every `SHARED` read command in `src/lib/bridge/sharedReads.ts` is a registered command.
 * 4. Pages and components never import `invoke` from `@tauri-apps/api/core` directly.
 * 5. Removed 2.x LAN capture / MITM commands (`start_capture`, `stop_capture`, `mitm_proxy`) never return.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function walkFiles(dir, extensions, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extensions, out);
    else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

function stripRustLineComments(source) {
  return source
    .split(/\r?\n/)
    .map((line) => {
      let inStr = false;
      let escaped = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inStr) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') {
          inStr = true;
        } else if (ch === '/' && line[i + 1] === '/') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

/** Extract registered Tauri command names and any duplicates from `tauri::generate_handler![...]` using balanced brackets. */
export function extractRegisteredCommands(libRsSource) {
  const marker = 'tauri::generate_handler![';
  const start = libRsSource.indexOf(marker);
  if (start < 0) return { found: false, commands: new Set(), duplicates: [] };
  let depth = 0;
  let end = -1;
  for (let i = start + 'tauri::generate_handler!'.length; i < libRsSource.length; i += 1) {
    const ch = libRsSource[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return { found: false, commands: new Set(), duplicates: [] };
  const body = stripRustLineComments(libRsSource.slice(start + marker.length, end));
  const commands = new Set();
  const duplicates = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#[')) continue;
    for (const part of line.split(',')) {
      const clean = part.trim();
      if (!clean || clean.startsWith('#[')) continue;
      const ident = clean.split('::').pop()?.trim();
      if (ident && /^[a-z][a-z0-9_]*$/.test(ident)) {
        if (commands.has(ident)) duplicates.push(ident);
        commands.add(ident);
      }
    }
  }
  return { found: true, commands, duplicates };
}

/** Extract `#[tauri::command]` function names from Rust sources (handles attributes and doc comments). */
export function extractDefinedTauriCommands(sources) {
  const defined = new Map();
  const attrRe = /#\[tauri::command(?:\([^)]*\))?\]/g;
  for (const { path: relPath, content } of sources) {
    let match;
    while ((match = attrRe.exec(content)) !== null) {
      const rest = content.slice(match.index + match[0].length, match.index + match[0].length + 800);
      const cleaned = rest
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/\/\/[^\n]*/g, ' ')
        .replace(/#\[[^\]]*\]/g, ' ');
      const fnMatch = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-z][a-z0-9_]*)\b/.exec(cleaned);
      if (fnMatch) defined.set(fnMatch[1], relPath);
    }
  }
  return defined;
}

/**
 * Extract command string literals passed to `call`, `send`, `invoke`, or `tauriInvoke`,
 * skipping nested TypeScript generic arguments like `call<Page<Workout>>('cmd')`.
 */
export function extractFrontendInvokedCommands(sources) {
  const invoked = new Map();
  const callRe = /\b(?:call|send|invoke|tauriInvoke)\b/g;
  for (const { path: relPath, content } of sources) {
    const code = content
      .replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length))
      .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    let match;
    while ((match = callRe.exec(code)) !== null) {
      let i = match.index + match[0].length;
      while (i < code.length && /\s/.test(code[i])) i += 1;
      if (code[i] === '<') {
        let depth = 0;
        let closed = false;
        while (i < code.length) {
          if (code[i] === '<') depth += 1;
          else if (code[i] === '>') {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              closed = true;
              break;
            }
          } else if (code[i] === ';' || code[i] === '\n' && depth === 0) {
            break;
          }
          i += 1;
        }
        if (!closed) continue;
        while (i < code.length && /\s/.test(code[i])) i += 1;
      }
      if (code[i] !== '(') continue;
      i += 1;
      while (i < code.length && /\s/.test(code[i])) i += 1;
      const quote = code[i];
      if (quote !== "'" && quote !== '"') continue;
      const endQuote = code.indexOf(quote, i + 1);
      if (endQuote < 0) continue;
      const name = code.slice(i + 1, endQuote);
      if (!name || name.startsWith('plugin:')) continue;
      if (!/^[a-z][a-z0-9_]*$/.test(name)) continue;
      if (!invoked.has(name)) invoked.set(name, []);
      invoked.get(name).push(relPath);
    }
  }
  return invoked;
}

/** Extract command names listed in `SHARED = new Set([...])` from `sharedReads.ts`. */
export function extractSharedReadCommands(sharedReadsSource) {
  const match = /const\s+SHARED\s*=\s*new\s+Set\(\[([\s\S]*?)\]\)/.exec(sharedReadsSource);
  if (!match) return [];
  return [...match[1].matchAll(/['"]([a-z][a-z0-9_]*)['"]/g)].map((m) => m[1]);
}

/** Flag any non-test file outside `src/lib/bridge/` importing `invoke` from `@tauri-apps/api/core`. */
export function findDirectTauriInvokeImports(sources) {
  const errors = [];
  const importRe = /import\s+(?!type\b)([^;]*?)\s+from\s+['"]@tauri-apps\/api\/core['"]/g;
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (norm === 'src/lib/bridge/ipc.ts' || /(^|\/)__tests__\//.test(norm) || /\.test\.[cm]?[jt]s$/.test(norm)) {
      continue;
    }
    const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    for (const match of code.matchAll(importRe)) {
      const clause = match[1];
      if (/\binvoke\b/.test(clause) || /\*\s+as\b/.test(clause)) {
        errors.push(`${norm}: direct @tauri-apps/api/core invoke import outside src/lib/bridge/ipc.ts`);
      }
    }
  }
  return errors;
}

const REMOVED_CAPTURE_RE = /\b(?:start_capture|stop_capture|mitm_proxy)\b/;

/** Flag reintroduction of removed 2.x LAN MITM / capture symbols. */
export function findRemovedCaptureSymbols(sources) {
  const errors = [];
  for (const { path: relPath, content } of sources) {
    const norm = relPath.replace(/\\/g, '/');
    if (/(^|\/)(__tests__|tests)\//.test(norm) || /(?:^|\/)tests\.rs$/.test(norm) || /\.test\.[cm]?[jt]s$/.test(norm)) {
      continue;
    }
    const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
    const hit = REMOVED_CAPTURE_RE.exec(code);
    if (hit) {
      errors.push(`${norm}: removed 2.x capture symbol "${hit[0]}" is forbidden`);
    }
  }
  return errors;
}

export function checkRepoContracts(repoRoot) {
  const errors = [];
  const libRsPath = join(repoRoot, 'src-tauri', 'src', 'lib.rs');
  const libRs = readFileSync(libRsPath, 'utf8');
  const { found, commands: registered, duplicates } = extractRegisteredCommands(libRs);
  if (!found) {
    errors.push('src-tauri/src/lib.rs: could not locate tauri::generate_handler![...]');
  }
  for (const dup of duplicates) {
    errors.push(`src-tauri/src/lib.rs: command "${dup}" is registered more than once in generate_handler!`);
  }

  const rustFiles = walkFiles(join(repoRoot, 'src-tauri', 'src'), ['.rs']).map((full) => ({
    path: relative(repoRoot, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  const coreRustFiles = walkFiles(join(repoRoot, 'src-tauri', 'crates'), ['.rs']).map((full) => ({
    path: relative(repoRoot, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  const defined = extractDefinedTauriCommands(rustFiles);

  for (const [cmd, file] of defined) {
    if (!registered.has(cmd)) {
      errors.push(`${file}: #[tauri::command] "${cmd}" is not registered in src-tauri/src/lib.rs generate_handler!`);
    }
  }
  for (const cmd of registered) {
    if (!defined.has(cmd)) {
      errors.push(`src-tauri/src/lib.rs: registered command "${cmd}" has no matching #[tauri::command] definition`);
    }
  }

  const tsFiles = walkFiles(join(repoRoot, 'src'), ['.ts', '.vue']).map((full) => ({
    path: relative(repoRoot, full).replace(/\\/g, '/'),
    content: readFileSync(full, 'utf8'),
  }));
  const nonDemoTsFiles = tsFiles.filter(
    ({ path: p }) => !p.startsWith('src/demo/') && !p.includes('/__tests__/') && !p.endsWith('.test.ts'),
  );
  const invoked = extractFrontendInvokedCommands(nonDemoTsFiles);
  for (const [cmd, files] of invoked) {
    if (!registered.has(cmd)) {
      errors.push(`${files[0]}: frontend invokes unregistered Tauri command "${cmd}"`);
    }
  }

  const sharedReadsPath = join(repoRoot, 'src', 'lib', 'bridge', 'sharedReads.ts');
  const sharedCmds = extractSharedReadCommands(readFileSync(sharedReadsPath, 'utf8'));
  for (const cmd of sharedCmds) {
    if (!registered.has(cmd)) {
      errors.push(`src/lib/bridge/sharedReads.ts: SHARED command "${cmd}" is not registered in lib.rs`);
    }
  }

  errors.push(...findDirectTauriInvokeImports(tsFiles));
  errors.push(...findRemovedCaptureSymbols([...tsFiles, ...rustFiles, ...coreRustFiles]));

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      registered: registered.size,
      defined: defined.size,
      invoked: invoked.size,
      shared: sharedCmds.length,
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const result = checkRepoContracts(repoRoot);
  if (!result.ok) {
    for (const err of result.errors) console.error(`ERROR: ${err}`);
    process.exit(1);
  }
  console.log(
    `Contracts OK: ${result.stats.registered} registered Tauri commands (${result.stats.invoked} invoked by frontend, ${result.stats.shared} shared reads).`,
  );
}
