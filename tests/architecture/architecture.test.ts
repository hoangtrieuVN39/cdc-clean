// @vitest-environment node
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

// Dependency rules: modules/<ctx>/{domain,application,infrastructure}, lib/, shared/, app/.
// Each rule lists the offending `file -> import` pairs (or files).

const SRC = fileURLToPath(new URL('../../src', import.meta.url));

interface SourceFile {
  path: string; // posix, relative to src/
  text: string;
  imports: string[];
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name);

    return statSync(full).isDirectory()
      ? walk(full)
      : /\.tsx?$/.test(name)
        ? [full]
        : [];
  });
}

const IMPORT_PATTERN =
  /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g;

const FILES: SourceFile[] = walk(SRC).map(full => {
  const text = readFileSync(full, 'utf8');

  const imports = [...text.matchAll(IMPORT_PATTERN)].map(
    match => match[1] ?? match[2] ?? '',
  );

  return {path: relative(SRC, full).split(sep).join('/'), text, imports};
});

const isTest = (file: SourceFile) => /\.test\.tsx?$/.test(file.path);

/** Resolves an import to a src-relative posix path ('' for packages). */
function target(file: SourceFile, specifier: string): string {
  if (specifier.startsWith('@/')) {
    return specifier.slice(2);
  }

  if (!specifier.startsWith('.')) {
    return '';
  }

  const parts = file.path.split('/').slice(0, -1);

  for (const segment of specifier.split('/')) {
    if (segment === '..') {
      parts.pop();
    } else if (segment !== '.') {
      parts.push(segment);
    }
  }

  return parts.join('/');
}

const moduleOf = (path: string) => path.match(/^modules\/([^/]+)/)?.[1];

const layerOf = (path: string) =>
  path.match(/^modules\/[^/]+\/(domain|application|infrastructure)(\/|$)/)?.[1];

const inAppDi = (path: string) => path.startsWith('app/di/');
const inModuleDi = (path: string) => /^modules\/[^/]+\/di(\/|$)/.test(path);

const inDi = (path: string) =>
  inAppDi(path) || inModuleDi(path) || path.startsWith('shared/di/');

const isAppRoot = (path: string) =>
  /^app\/customs-declaration\/App\.tsx$/.test(path);

// Workflow components own one feature lifecycle; leaf views consume their local props.
const WORKFLOW_COMPONENTS: Readonly<Record<string, true>> = {
  'app/customs-declaration/goods/components/goods-section': true,
  'app/customs-declaration/goods/components/goods-catalog-import/goods-catalog-import-dialog': true,
};

const isWorkflowComponent = (path: string) =>
  WORKFLOW_COMPONENTS[path.replace(/\.tsx$/, '')] === true;

const isGoodsView = (path: string) =>
  FILES.some(
    file =>
      /^app\/customs-declaration\/goods\//.test(file.path) &&
      file.path === path &&
      file.path.endsWith('.tsx'),
  );

/** React hooks (`use-*`) and pure view models (`model/`). */
const isInHooksOrModelFolder = (path: string) =>
  /^app\/.+\/(hooks|model)\//.test(path);

/** Only React hooks hold data-layer state; presentational components may still import pure models (`model/`). */
const isAppHook = (path: string) => /^app\/.+\/hooks\/use-[^/]+$/.test(path);

function violations(
  predicate: (file: SourceFile, specifier: string, resolved: string) => boolean,
  scope: (file: SourceFile) => boolean = file => !isTest(file),
) {
  return FILES.filter(scope).flatMap(file =>
    file.imports
      .filter(specifier => predicate(file, specifier, target(file, specifier)))
      .map(specifier => `${file.path} -> ${specifier}`),
  );
}

describe('architecture rules', () => {
  it('domain imports only its own domain, and no package', () => {
    expect(
      violations((file, _specifier, resolved) => {
        if (layerOf(file.path) !== 'domain') {
          return false;
        }

        return (
          !resolved ||
          !resolved.startsWith(`modules/${moduleOf(file.path)}/domain`)
        );
      }),
    ).toEqual([]);
  });

  it('application imports only its own application and domain, and no package', () => {
    expect(
      violations((file, _specifier, resolved) => {
        if (layerOf(file.path) !== 'application') {
          return false;
        }

        return (
          moduleOf(resolved) !== moduleOf(file.path) ||
          !['application', 'domain'].includes(layerOf(resolved) ?? '')
        );
      }),
    ).toEqual([]);
  });

  it('infrastructure imports only its own module, lib/infrastructure and lib/validation', () => {
    expect(
      violations((file, _specifier, resolved) => {
        if (layerOf(file.path) !== 'infrastructure') {
          return false;
        }

        if (!resolved) {
          return true;
        }

        const ctx = moduleOf(file.path);

        return (
          !resolved.startsWith(`modules/${ctx}/`) &&
          !/^lib\/(infrastructure|validation)(\/|$)/.test(resolved)
        );
      }),
    ).toEqual([]);
  });

  it('outside a module only its public API is imported', () => {
    expect(
      violations(
        (file, _specifier, resolved) => {
          const ctx = moduleOf(resolved);
          if (!ctx || moduleOf(file.path) === ctx) {
            return false;
          }

          return resolved !== `modules/${ctx}`;
        },
        () => true,
      ),
    ).toEqual([]);
  });

  it('the shared kernel (lib/) knows no module, shared helper, or app code', () => {
    expect(
      violations(
        (file, _specifier, resolved) =>
          file.path.startsWith('lib/') &&
          /^(modules|shared|app)\//.test(resolved),
      ),
    ).toEqual([]);
  });

  it('React lives in app code and shared UI and hooks only', () => {
    expect(
      violations(
        (file, specifier) =>
          !/^(app\/|shared\/(hooks\/|ui\/))/.test(file.path) &&
          /^(react|react-dom)(\/|$)|^@logiup\/frontend-core\/react$/.test(
            specifier,
          ),
        () => true,
      ),
    ).toEqual([]);
  });

  it('keeps the DI container in di/ and its React binding in workflow components or App', () => {
    expect(
      violations((file, specifier) => {
        // App receives the built AppCore (type only) from the composition root.
        if (specifier === '@logiup/frontend-core') {
          return (
            file.path !== 'app/di/index.ts' &&
            !inModuleDi(file.path) &&
            !file.path.startsWith('shared/di/') &&
            !isAppRoot(file.path)
          );
        }

        if (specifier === '@logiup/frontend-core/react') {
          return !isWorkflowComponent(file.path) && !isAppRoot(file.path);
        }

        return false;
      }),
    ).toEqual([]);
  });

  it('only di/ creates repositories, adapters, use cases, services and telemetry, or registers providers', () => {
    const offenders = FILES.filter(file => !isTest(file) && !inDi(file.path))
      .filter(file =>
        /\bnew [A-Z]\w*(Repository|UseCase|Service|Telemetry)\(|\b(asSingleton|asValue)\(/.test(
          file.text,
        ),
      )
      .map(file => file.path);

    expect(offenders).toEqual([]);
  });

  it('useService is called only in workflow components', () => {
    const offenders = FILES.filter(
      file =>
        !isTest(file) &&
        /\buseService\(/.test(file.text) &&
        !isWorkflowComponent(file.path),
    ).map(file => file.path);

    expect(offenders).toEqual([]);
  });

  it('leaf views take props only: no DI or data hooks', () => {
    expect(
      violations(
        (_file, specifier, resolved) =>
          specifier.startsWith('@logiup/frontend-core') ||
          inDi(resolved) ||
          isAppHook(resolved.replace(/\.tsx?$/, '')),
        file =>
          !isTest(file) &&
          isGoodsView(file.path) &&
          !isWorkflowComponent(file.path),
      ),
    ).toEqual([]);
  });

  it('leaf views do not import workflow components', () => {
    expect(
      violations(
        (_file, _specifier, resolved) =>
          isWorkflowComponent(resolved) ||
          resolved === 'app/customs-declaration/goods',
        file =>
          !isTest(file) &&
          isGoodsView(file.path) &&
          !isWorkflowComponent(file.path),
      ),
    ).toEqual([]);
  });

  it('goods presentation never imports infrastructure directly', () => {
    expect(
      violations(
        (_file, _specifier, resolved) =>
          resolved.startsWith('lib/infrastructure/') ||
          layerOf(resolved) === 'infrastructure',
        file =>
          !isTest(file) &&
          file.path.startsWith('app/customs-declaration/goods/'),
      ),
    ).toEqual([]);
  });

  it('hooks and view models get services and use cases passed in: no DI, no components', () => {
    expect(
      violations(
        (file, _specifier, resolved) =>
          isInHooksOrModelFolder(file.path) &&
          (inDi(resolved) || isGoodsView(`${resolved}.tsx`)),
      ),
    ).toEqual([]);
  });

  it('shared code and app translations know no business module or app implementation', () => {
    expect(
      violations(
        (file, _specifier, resolved) =>
          /^(shared\/|app\/[^/]+\/i18n\/)/.test(file.path) &&
          /^modules\//.test(resolved),
      ),
    ).toEqual([]);
  });

  it('no module-level mutable state in modules/ and lib/', () => {
    const offenders = FILES.filter(
      file => !isTest(file) && /^(modules|lib)\//.test(file.path),
    )
      .filter(file => /^(export\s+)?let\s+\w+/m.test(file.text))
      .map(file => file.path);

    expect(offenders).toEqual([]);
  });
});
