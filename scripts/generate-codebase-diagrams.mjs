import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT_DIR = path.join(ROOT, 'artifacts', 'codebase-diagrams');
const SOURCE_ROOTS = ['src', 'scripts'];
const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.ts', '.svelte']);
const IMPORT_PATTERN =
  /\b(?:import|export)\s+(?:[^'"]*?\s+from\s*)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function escapeDot(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\\"').replaceAll('\n', '\\n');
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await collectFiles(absolutePath)));
      continue;
    }

    const extension = path.extname(entry.name);
    if (
      entry.isFile() &&
      SOURCE_EXTENSIONS.has(extension) &&
      !/\.(test|spec)\.(js|mjs|ts)$/.test(entry.name)
    ) {
      files.push(absolutePath);
    }
  }

  return files;
}

function resolveLocalImport(specifier, importer, knownFiles) {
  let basePath;

  if (specifier.startsWith('$lib/')) {
    basePath = path.join(ROOT, 'src', 'lib', specifier.slice('$lib/'.length));
  } else if (specifier.startsWith('.')) {
    basePath = path.resolve(path.dirname(importer), specifier);
  } else {
    return null;
  }

  const candidates = [
    basePath,
    ...[...SOURCE_EXTENSIONS].map((extension) => basePath + extension),
    path.join(basePath, 'index.js'),
    path.join(basePath, 'index.ts'),
  ];

  return candidates.find((candidate) => knownFiles.has(candidate)) ?? null;
}

function getImports(source) {
  const imports = new Set();
  IMPORT_PATTERN.lastIndex = 0;

  for (const match of source.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2];
    if (specifier) imports.add(specifier);
  }

  return imports;
}

function moduleGroup(relativePath) {
  if (relativePath.startsWith('src/routes/')) return 'Routes';
  if (relativePath.startsWith('src/lib/api/')) return 'API and caching';
  if (relativePath.startsWith('src/lib/compute/')) return 'Domain logic';
  if (relativePath.startsWith('src/lib/components/')) return 'Shared components';
  if (relativePath.startsWith('src/lib/utils/')) return 'Utilities';
  if (relativePath.startsWith('scripts/')) return 'Maintenance scripts';
  return 'Application shell';
}

function moduleLabel(relativePath) {
  const segments = relativePath.split(path.sep);
  if (relativePath.startsWith('src/routes/')) {
    const routePath = segments.slice(2, -1).join('/');
    return routePath ? routePath + ' / ' + segments.at(-1) : 'home / ' + segments.at(-1);
  }
  return segments.slice(-2).join(' / ');
}

function buildDependencyDot(files, edges) {
  const groups = new Map();

  for (const file of files) {
    const relativePath = path.relative(ROOT, file);
    const group = moduleGroup(relativePath);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ file, relativePath });
  }

  const ids = new Map(files.map((file, index) => [file, 'module_' + index]));
  const lines = [
    'digraph CodebaseDependencies {',
    '  graph [rankdir="LR", bgcolor="white", pad="0.3", nodesep="0.28", ranksep="0.8",',
    '    fontname="Arial", fontsize="18", labelloc="t", label="BFA codebase module dependencies"];',
    '  node [shape="box", style="rounded,filled", fillcolor="#f4f6f8", color="#526273",',
    '    fontname="Arial", fontsize="9", margin="0.10,0.06"];',
    '  edge [color="#718096", arrowsize="0.65"];',
  ];

  for (const [groupIndex, [group, entries]] of [...groups.entries()].entries()) {
    lines.push('  subgraph cluster_' + groupIndex + ' {');
    lines.push('    label="' + escapeDot(group) + '";');
    lines.push('    color="#cbd5e0"; style="rounded"; fontname="Arial"; fontsize="11";');

    for (const entry of entries) {
      const id = ids.get(entry.file);
      lines.push(
        '    ' +
          id +
          ' [label="' +
          escapeDot(moduleLabel(entry.relativePath)) +
          '"];',
      );
    }

    lines.push('  }');
  }

  for (const [from, to] of edges) {
    lines.push('  ' + ids.get(from) + ' -> ' + ids.get(to) + ';');
  }

  lines.push('}');
  return lines.join('\n') + '\n';
}

function buildArchitectureDot() {
  return `digraph BFAArchitecture {
  graph [rankdir="LR", bgcolor="white", pad="0.35", nodesep="0.55", ranksep="0.85",
    fontname="Arial", fontsize="20", labelloc="t", label="Badger Fantasy Association — application architecture"];
  node [shape="box", style="rounded,filled", fontname="Arial", fontsize="11",
    color="#526273", margin="0.18,0.12"];
  edge [color="#64748b", penwidth="1.5", arrowsize="0.75", fontname="Arial", fontsize="9"];

  browser [label="Browser\nBFA visitors + league managers", fillcolor="#e8f1fb"];
  app [label="SvelteKit application\nStatic app shell + client-side routes", fillcolor="#e8f1fb"];
  routes [label="src/routes\nHome · Standings · Matchups\nRecords · Rosters · Honor Hall", fillcolor="#eef2f7"];
  components [label="src/lib/components\nShared UI components", fillcolor="#eef2f7"];
  compute [label="src/lib/compute\nScoring · Standings · Matchups\nBrackets · Trends · Owner stats", fillcolor="#e8f5ee"];
  utils [label="src/lib/utils\nFormatting · Positions · Labels", fillcolor="#eef2f7"];
  api [label="src/lib/api\nSleeper client · Season loader · Cache", fillcolor="#fff4df"];
  sleeper [shape="cylinder", label="Sleeper public API\nLeague · Rosters · Players · Matchups", fillcolor="#fff4df"];
  snapshots [shape="folder", label="static/season_matchups/*.json\nHistorical starter + score snapshots", fillcolor="#fff4df"];
  cache [shape="cylinder", label="Browser storage\nlocalStorage · IndexedDB · memory", fillcolor="#f5edff"];

  browser -> app;
  app -> routes;
  routes -> components [label="renders"];
  routes -> compute [label="calculates league stats"];
  routes -> api [label="loads league data"];
  routes -> utils [label="formats display data"];
  compute -> utils;
  api -> sleeper [label="live league data"];
  api -> snapshots [label="completed-week snapshots"];
  api -> cache [label="cached responses"];
}`;
}

function buildDeliveryDot() {
  return `digraph BFADelivery {
  graph [rankdir="LR", bgcolor="white", pad="0.35", nodesep="0.45", ranksep="0.7",
    fontname="Arial", fontsize="20", labelloc="t", label="BFA continuous integration and deployment"];
  node [shape="box", style="rounded,filled", fontname="Arial", fontsize="10",
    color="#526273", margin="0.16,0.11"];
  edge [color="#64748b", penwidth="1.4", arrowsize="0.7"];

  github [label="GitHub main\nSource of truth", fillcolor="#e8f1fb"];
  mirror [label="GitHub Actions\nMirror main to GitLab", fillcolor="#e8f1fb"];
  quality [label="1 · Code quality\nPrettier + svelte-check", fillcolor="#eef2f7"];
  diagrams [label="2 · Architecture diagrams\nSVG + DOT artifacts", fillcolor="#e8f5ee"];
  tests [label="3 · Regression tests + build\nyarn test · yarn build", fillcolor="#eef2f7"];
  deploy [label="4 · Production deploy\nVercel CLI", fillcolor="#fff4df"];
  verify [label="5 · Production verification\nHTTP response check", fillcolor="#e8f5ee"];
  artifacts [shape="note", label="Downloadable diagrams\nGitLab job artifacts", fillcolor="#f5edff"];

  github -> mirror -> quality -> diagrams -> tests -> deploy -> verify;
  diagrams -> artifacts [style="dashed", label="saved"];
}`;
}

await mkdir(OUTPUT_DIR, { recursive: true });

const files = (
  await Promise.all(
    SOURCE_ROOTS.map((directory) => collectFiles(path.join(ROOT, directory))),
  )
).flat();
const knownFiles = new Set(files);
const edges = [];

for (const file of files) {
  const source = await readFile(file, 'utf8');
  for (const specifier of getImports(source)) {
    const dependency = resolveLocalImport(specifier, file, knownFiles);
    if (dependency && dependency !== file) edges.push([file, dependency]);
  }
}

const uniqueEdges = [...new Map(edges.map((edge) => [edge.join('->'), edge])).values()];
const diagrams = [
  ['architecture-overview', buildArchitectureDot()],
  ['module-dependencies', buildDependencyDot(files, uniqueEdges)],
  ['delivery-pipeline', buildDeliveryDot()],
];

for (const [name, dot] of diagrams) {
  await writeFile(path.join(OUTPUT_DIR, name + '.dot'), dot, 'utf8');
}

const manifest = {
  generatedAt: new Date().toISOString(),
  sourceFiles: files.length,
  localImportEdges: uniqueEdges.length,
  diagrams: diagrams.map(([name]) => ({
    name,
    dot: name + '.dot',
    svg: name + '.svg',
  })),
};

await writeFile(
  path.join(OUTPUT_DIR, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
  'utf8',
);

await writeFile(
  path.join(OUTPUT_DIR, 'README.txt'),
  [
    'BFA codebase diagrams',
    '',
    'SVG files are ready to view in a browser or image viewer.',
    'DOT files are editable Graphviz source and can be regenerated with Graphviz.',
    'manifest.json records the number of source files and local import links analyzed.',
    '',
    'The module dependency map is generated by scanning local JavaScript, TypeScript,',
    'and Svelte imports in src/ and scripts/. External package imports are omitted.',
  ].join('\n') + '\n',
  'utf8',
);

console.log(
  'Generated ' +
    diagrams.length +
    ' diagram sources from ' +
    files.length +
    ' source files and ' +
    uniqueEdges.length +
    ' local import relationships.',
);
