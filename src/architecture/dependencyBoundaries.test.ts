import * as path from 'node:path'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

const projectRoot = ts.sys.getCurrentDirectory()
const sourceRoot = path.join(projectRoot, 'src')
const configPath = path.join(projectRoot, 'tsconfig.app.json')
const config = ts.readConfigFile(configPath, ts.sys.readFile)

if (config.error) {
  throw new Error(
    ts.flattenDiagnosticMessageText(config.error.messageText, '\n'),
  )
}

const compilerOptions = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  projectRoot,
).options

function projectRelative(filePath: string): string {
  return path.relative(projectRoot, filePath).split(path.sep).join('/')
}

function isWithin(filePath: string, directory: string): boolean {
  return filePath === directory || filePath.startsWith(directory + '/')
}

function targetsAny(target: string, directories: string[]): boolean {
  return directories.some((directory) => isWithin(target, directory))
}

function isShellFile(filePath: string): boolean {
  return (
    filePath === 'src/app/AppShell.tsx' ||
    isWithin(filePath, 'src/app/components') ||
    isWithin(filePath, 'src/app/layout') ||
    isWithin(filePath, 'src/app/navigation') ||
    isWithin(filePath, 'src/app/shell') ||
    isWithin(filePath, 'src/app/surfaces')
  )
}

function isPlatformPackage(moduleSpecifier: string): boolean {
  return (
    moduleSpecifier === 'react' ||
    moduleSpecifier.startsWith('react/') ||
    moduleSpecifier === 'react-dom' ||
    moduleSpecifier.startsWith('react-dom/') ||
    moduleSpecifier.startsWith('@capacitor/')
  )
}

function collectImports(sourceText: string, fileName: string): string[] {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const imports = new Set<string>()
  const add = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteralLike(node)) imports.add(node.text)
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier)
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal)
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      add(node.arguments[0])
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require'
    ) {
      add(node.arguments[0])
    }
    ts.forEachChild(node, visit)
  }

  visit(source)
  return [...imports]
}

function resolveTarget(
  importer: string,
  moduleSpecifier: string,
  options: ts.CompilerOptions = compilerOptions,
): string | null {
  const resolved = ts.resolveModuleName(
    moduleSpecifier,
    importer,
    options,
    ts.sys,
  ).resolvedModule
  return resolved ? path.resolve(resolved.resolvedFileName) : null
}

function getViolation(
  importer: string,
  moduleSpecifier: string,
  resolvedTarget: string | null,
): string | null {
  const source = projectRelative(importer)
  const target = resolvedTarget ? projectRelative(resolvedTarget) : ''
  const platformPackage = isPlatformPackage(moduleSpecifier)
  const androidPackage = moduleSpecifier.startsWith('@capacitor/android')
  const androidPath = /(^|\/)android\//.test(moduleSpecifier)

  if (
    isWithin(source, 'src/domain') &&
    (platformPackage ||
      androidPath ||
      targetsAny(target, [
        'src/application',
        'src/infrastructure',
        'src/features',
        'src/app',
        'src/overlay-engine',
        'android',
      ]))
  ) {
    return 'domain must remain independent of application, infrastructure, UI, and platform'
  }

  if (
    isWithin(source, 'src/application') &&
    (platformPackage ||
      androidPath ||
      targetsAny(target, [
        'src/infrastructure',
        'src/features',
        'src/app',
        'src/overlay-engine',
        'android',
      ]))
  ) {
    return 'application may depend inward on domain and ports, not infrastructure or presentation'
  }

  if (
    isShellFile(source) &&
    (moduleSpecifier.startsWith('@capacitor/') ||
      androidPath ||
      targetsAny(target, [
        'src/features',
        'src/application',
        'src/infrastructure',
        'src/overlay-engine',
        'android',
      ]))
  ) {
    return 'app shell, navigation, layout, and surface composition must remain feature-agnostic'
  }

  const sourceFeature = source.match(/^src\/features\/([^/]+)\//)?.[1]
  const targetFeature = target.match(/^src\/features\/([^/]+)\//)?.[1]

  if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
    return 'feature must not import another feature internals'
  }

  if (
    sourceFeature &&
    target.startsWith('src/app/') &&
    !(
      isWithin(target, 'src/app/ui') ||
      target.startsWith('src/app/components/SwipeAction.') ||
      target.startsWith('src/app/features/FeatureDefinition.')
    )
  ) {
    return 'features must depend on application contracts, not app composition or platform wiring'
  }

  if (
    sourceFeature &&
    targetsAny(target, ['src/infrastructure/platform'])
  ) {
    return 'features must depend on application ports, not concrete platform adapters'
  }

  if (
    sourceFeature &&
    (androidPackage ||
      androidPath ||
      targetsAny(target, [
        'src/infrastructure/persistence',
        'src/overlay-engine',
        'android',
      ]))
  ) {
    return 'features must use application contracts, not persistence or Android implementations'
  }

  return null
}

function productionFiles(): string[] {
  return ts.sys
    .readDirectory(sourceRoot, ['.ts', '.tsx'])
    .filter(
      (filePath) =>
        !filePath.endsWith('.d.ts') &&
        !/\.(test|spec)\.(ts|tsx)$/.test(filePath),
    )
}

const aliasOptions: ts.CompilerOptions = {
  ...compilerOptions,
  baseUrl: projectRoot,
  paths: {
    ...compilerOptions.paths,
    '@infra/*': ['src/infrastructure/*'],
    '@features/*': ['src/features/*'],
    '@contracts/*': ['src/application/ports/*'],
  },
}

function expectViolation(
  importer: string,
  specifier: string,
  expected: string,
  options: ts.CompilerOptions = compilerOptions,
): void {
  const target = resolveTarget(importer, specifier, options)
  expect(getViolation(importer, specifier, target)).toContain(expected)
}

function expectAllowed(
  importer: string,
  specifier: string,
  options: ts.CompilerOptions = compilerOptions,
): void {
  const target = resolveTarget(importer, specifier, options)
  expect(target).not.toBeNull()
  expect(getViolation(importer, specifier, target)).toBeNull()
}

describe('architecture dependency boundaries', () => {
  it('recognizes type-only, re-export, import-type, and dynamic imports', () => {
    const imports = collectImports(
      [
        "import type { Shift } from '../../domain/shift/Shift'",
        "export type { DriverStateRepository } from '../../application/ports/DriverStateRepository'",
        "type Repository = import('../../application/ports/DriverStateRepository').DriverStateRepository",
        "void import('../../features/fuel/FuelShortcut')",
      ].join('\n'),
      path.join(sourceRoot, 'architecture', 'Fixture.ts'),
    )

    expect(imports).toEqual([
      '../../domain/shift/Shift',
      '../../application/ports/DriverStateRepository',
      '../../features/fuel/FuelShortcut',
    ])
  })

  it('resolves aliases before checking boundaries', () => {
    const importer = path.join(sourceRoot, 'domain', 'trip', 'Probe.ts')
    expectViolation(
      importer,
      '@infra/platform/OverlayControl',
      'domain',
      aliasOptions,
    )
  })

  it('allows domain and shared contract imports in features', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    expectAllowed(importer, '../../domain/trip/Trip')
    expectAllowed(importer, '@contracts/DriverStateRepository', aliasOptions)
  })

  it('rejects relative and aliased cross-feature imports', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    expectViolation(importer, '../fuel/FuelShortcut', 'another feature')
    expectViolation(
      importer,
      '@features/fuel/FuelShortcut',
      'another feature',
      aliasOptions,
    )
  })

  it('rejects feature access to app composition and concrete platform adapters', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    expectViolation(
      importer,
      '../../app/driverOperations',
      'app composition',
    )
    expectViolation(
      importer,
      '../../infrastructure/platform/OverlayControl',
      'concrete platform adapters',
    )
    expectAllowed(importer, '../../app/ui/ActionButton')
    expectAllowed(importer, '../../app/components/SwipeAction')
    expectAllowed(importer, '../../app/features/FeatureDefinition')
  })

  it('rejects feature access to persistence and overlay adapters', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    expectViolation(
      importer,
      '../../infrastructure/persistence/createDriverStateRepository',
      'persistence',
    )
    expectViolation(
      importer,
      '../../overlay-engine/NativeOverlayDriverStateRepository',
      'persistence',
    )
  })

  it('rejects inward-layer platform imports and shell feature imports', () => {
    const domainImporter = path.join(sourceRoot, 'domain', 'trip', 'Probe.ts')
    const applicationImporter = path.join(
      sourceRoot,
      'application',
      'driver-operations',
      'Probe.ts',
    )
    const shellImporter = path.join(
      sourceRoot,
      'app',
      'shell',
      'ShellComposition.ts',
    )

    expect(getViolation(domainImporter, 'react', null)).toContain('domain')
    expect(
      getViolation(applicationImporter, '@capacitor/core', null),
    ).toContain('application')
    expectViolation(
      shellImporter,
      '../../features/drive/DriveScreen',
      'feature-agnostic',
    )
  })

  it('excludes test fixtures from the production dependency graph', () => {
    const files = productionFiles()
    expect(files.some((file) => /\.(test|spec)\.(ts|tsx)$/.test(file))).toBe(
      false,
    )
    expect(
      files.some((file) =>
        file.endsWith('src/features/drive/useFareActions.ts'),
      ),
    ).toBe(true)
  })

  it('checks the actual production dependency graph', () => {
    const violations: string[] = []

    for (const importer of productionFiles()) {
      const sourceText = ts.sys.readFile(importer)
      if (sourceText === undefined) continue

      for (const specifier of collectImports(sourceText, importer)) {
        const target = resolveTarget(importer, specifier)
        const violation = getViolation(importer, specifier, target)
        if (violation) {
          violations.push(
            projectRelative(importer) + ' -> ' + specifier + ': ' + violation,
          )
        }
      }
    }

    expect(violations).toEqual([])
  })

  it('keeps fare and cancellation hooks independent of OverlayControl', () => {
    const hooks = [
      path.join(sourceRoot, 'features', 'drive', 'useFareActions.ts'),
      path.join(sourceRoot, 'features', 'drive', 'useCancellationActions.ts'),
    ]

    for (const importer of hooks) {
      const sourceText = ts.sys.readFile(importer) ?? ''
      const targets = collectImports(sourceText, importer)
        .map((specifier) => resolveTarget(importer, specifier))
        .filter((target): target is string => target !== null)
        .map(projectRelative)

      expect(
        targets.some((target) =>
          target.startsWith('src/infrastructure/platform/OverlayControl.'),
        ),
      ).toBe(false)
    }
  })
})
