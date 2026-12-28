import * as path from 'node:path'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

const projectRoot = ts.sys.getCurrentDirectory()
const sourceRoot = path.join(projectRoot, 'src')
const configPath = path.join(projectRoot, 'tsconfig.app.json')
const config = ts.readConfigFile(configPath, ts.sys.readFile)

if (config.error) {
  throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'))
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

function isShellCompositionFile(filePath: string): boolean {
  return (
    filePath === 'src/app/AppShell.tsx' ||
    isWithin(filePath, 'src/app/components') ||
    isWithin(filePath, 'src/app/layout') ||
    isWithin(filePath, 'src/app/navigation') ||
    isWithin(filePath, 'src/app/shell') ||
    isWithin(filePath, 'src/app/surfaces')
  )
}

function isReactOrPlatformPackage(moduleSpecifier: string): boolean {
  return (
    moduleSpecifier === 'react' ||
    moduleSpecifier.startsWith('react/') ||
    moduleSpecifier === 'react-dom' ||
    moduleSpecifier.startsWith('react-dom/') ||
    moduleSpecifier.startsWith('@capacitor/')
  )
}

/** Collect static, type-only, re-export, import-type, dynamic, and require imports. */
function getModuleSpecifiers(
  sourceText: string,
  fileName: string,
): string[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const specifiers = new Set<string>()

  const addStringLiteral = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteralLike(node)) specifiers.add(node.text)
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      addStringLiteral(node.moduleSpecifier)
    }

    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument)
    ) {
      addStringLiteral(node.argument.literal)
    }

    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        addStringLiteral(node.arguments[0])
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require'
      ) {
        addStringLiteral(node.arguments[0])
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return [...specifiers]
}

function resolveModuleTarget(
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

/** Return a violation only when the resolved dependency crosses a forbidden boundary. */
function getBoundaryViolation(
  importer: string,
  moduleSpecifier: string,
  resolvedTarget: string | null,
): string | null {
  const source = projectRelative(importer)
  const target = resolvedTarget ? projectRelative(resolvedTarget) : ''
  const externalPlatform = isReactOrPlatformPackage(moduleSpecifier)
  const androidPackage = moduleSpecifier.startsWith('@capacitor/android')
  const androidPath = /(^|\/)android\//.test(moduleSpecifier)

  if (isWithin(source, 'src/domain')) {
    if (
      externalPlatform ||
      androidPath ||
      [
        'src/application',
        'src/infrastructure',
        'src/features',
        'src/app',
        'src/overlay-engine',
        'android',
      ].some((directory) => isWithin(target, directory))
    ) {
      return 'domain must remain independent of application, infrastructure, UI, and platform'
    }
  }

  if (isWithin(source, 'src/application')) {
    if (
      externalPlatform ||
      androidPath ||
      [
        'src/infrastructure',
        'src/features',
        'src/app',
        'src/overlay-engine',
        'android',
      ].some((directory) => isWithin(target, directory))
    ) {
      return 'application may depend inward on domain and ports, not infrastructure or presentation'
    }
  }

  if (isShellCompositionFile(source)) {
    if (
      moduleSpecifier.startsWith('@capacitor/') ||
      androidPath ||
      [
        'src/features',
        'src/application',
        'src/infrastructure',
        'src/overlay-engine',
        'android',
      ].some((directory) => isWithin(target, directory))
    ) {
      return 'app shell, navigation, layout, and surface composition must remain feature-agnostic'
    }
  }

  const sourceFeature = source.match(/^src\/features\/([^/]+)\//)?.[1]
  const targetFeature = target.match(/^src\/features\/([^/]+)\//)?.[1]

  if (sourceFeature) {
    if (targetFeature && sourceFeature !== targetFeature) {
      return 'feature must not import another feature internals'
    }
    if (
      androidPackage ||
      androidPath ||
      isWithin(target, 'src/infrastructure/persistence') ||
      isWithin(target, 'src/overlay-engine') ||
      isWithin(target, 'android')
    ) {
      return 'features must use application contracts, not persistence or Android implementations'
    }
  }

  return null
}

function getProductionSourceFiles(): string[] {
  return ts.sys
    .readDirectory(sourceRoot, ['.ts', '.tsx'])
    .filter(
      (filePath) =>
        !filePath.endsWith('.d.ts') &&
        !/\.(test|spec)\.(ts|tsx)$/.test(filePath),
    )
}

const aliasCompilerOptions: ts.CompilerOptions = {
  ...compilerOptions,
  baseUrl: projectRoot,
  paths: {
    ...compilerOptions.paths,
    '@infra/*': ['src/infrastructure/*'],
    '@features/*': ['src/features/*'],
    '@contracts/*': ['src/application/ports/*'],
    '@domain/*': ['src/domain/*'],
  },
}

describe('architecture dependency boundaries', () => {
  it('recognizes type-only imports, re-exports, import types, and dynamic imports', () => {
    const specifiers = getModuleSpecifiers(
      [
        "import type { Shift } from '../../domain/shift/Shift'",
        "export type { DriverStateRepository } from '../../application/ports/DriverStateRepository'",
        "type Repository = import('../../application/ports/DriverStateRepository').DriverStateRepository",
        "void import('../../features/fuel/FuelShortcut')",
      ].join('\n'),
      path.join(sourceRoot, 'architecture', 'Fixture.ts'),
    )

    expect(specifiers).toEqual([
      '../../domain/shift/Shift',
      '../../application/ports/DriverStateRepository',
      '../../features/fuel/FuelShortcut',
    ])
  })

  it('resolves aliased imports before applying layer rules', () => {
    const importer = path.join(sourceRoot, 'domain', 'trip', 'Probe.ts')
    const resolved = resolveModuleTarget(
      importer,
      '@infra/platform/OverlayControl',
      aliasCompilerOptions,
    )

    expect(resolved).not.toBeNull()
    expect(
      getBoundaryViolation(importer, '@infra/platform/OverlayControl', resolved),
    ).toContain('domain')
  })

  it('allows shared domain types and application-facing contracts in features', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    const domainTarget = resolveModuleTarget(
      importer,
      '../../domain/trip/Trip',
    )
    const contractTarget = resolveModuleTarget(
      importer,
      '@contracts/DriverStateRepository',
      aliasCompilerOptions,
    )

    expect(domainTarget).not.toBeNull()
    expect(contractTarget).not.toBeNull()
    expect(
      getBoundaryViolation(importer, '../../domain/trip/Trip', domainTarget),
    ).toBeNull()
    expect(
      getBoundaryViolation(
        importer,
        '@contracts/DriverStateRepository',
        contractTarget,
      ),
    ).toBeNull()
  })

  it('blocks relative and aliased cross-feature imports', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    const relativeTarget = resolveModuleTarget(
      importer,
      '../fuel/FuelShortcut',
    )
    const aliasedTarget = resolveModuleTarget(
      importer,
      '@features/fuel/FuelShortcut',
      aliasCompilerOptions,
    )

    expect(
      getBoundaryViolation(importer, '../fuel/FuelShortcut', relativeTarget),
    ).toContain('another feature')
    expect(
      getBoundaryViolation(
        importer,
        '@features/fuel/FuelShortcut',
        aliasedTarget,
      ),
    ).toContain('another feature')
  })

  it('blocks feature access to persistence and overlay-engine implementations', () => {
    const importer = path.join(sourceRoot, 'features', 'drive', 'Probe.ts')
    const persistenceTarget = resolveModuleTarget(
      importer,
      '../../infrastructure/persistence/createDriverStateRepository',
    )
    const overlayTarget = resolveModuleTarget(
      importer,
      '../../overlay-engine/NativeOverlayDriverStateRepository',
    )

    expect(
      getBoundaryViolation(
        importer,
        '../../infrastructure/persistence/createDriverStateRepository',
        persistenceTarget,
      ),
    ).toContain('persistence')
    expect(
      getBoundaryViolation(
        importer,
        '../../overlay-engine/NativeOverlayDriverStateRepository',
        overlayTarget,
      ),
    ).toContain('persistence')
  })

  it('blocks domain/application platform dependencies and shell feature imports', () => {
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
    const shellFeature = resolveModuleTarget(
      shellImporter,
      '../../features/drive/DriveScreen',
    )

    expect(getBoundaryViolation(domainImporter, 'react', null)).toContain(
      'domain',
    )
    expect(
      getBoundaryViolation(applicationImporter, '@capacitor/core', null),
    ).toContain('application')
    expect(
      getBoundaryViolation(
        shellImporter,
        '../../features/drive/DriveScreen',
        shellFeature,
      ),
    ).toContain('feature-agnostic')
  })

  it('excludes test fixtures from the production dependency graph', () => {
    const productionFiles = getProductionSourceFiles()
    expect(
      productionFiles.some((filePath) =>
        /\.(test|spec)\.(ts|tsx)$/.test(filePath),
      ),
    ).toBe(false)
    expect(
      productionFiles.some((filePath) =>
        filePath.endsWith('src/features/drive/useFareActions.ts'),
      ),
    ).toBe(true)
  })

  it('keeps the actual production dependency graph within the approved boundaries', () => {
    const violations: string[] = []

    for (const importer of getProductionSourceFiles()) {
      const sourceText = ts.sys.readFile(importer)
      if (sourceText === undefined) continue

      for (const moduleSpecifier of getModuleSpecifiers(
        sourceText,
        importer,
      )) {
        const target = resolveModuleTarget(importer, moduleSpecifier)
        const violation = getBoundaryViolation(
          importer,
          moduleSpecifier,
          target,
        )
        if (violation) {
          violations.push(
            projectRelative(importer) + ' -> ' + moduleSpecifier + ': ' + violation,
          )
        }
      }
    }

    expect(violations).toEqual([])
  })

  it('keeps fare and cancellation action hooks independent of OverlayControl', () => {
    const actionHooks = [
      path.join(sourceRoot, 'features', 'drive', 'useFareActions.ts'),
      path.join(sourceRoot, 'features', 'drive', 'useCancellationActions.ts'),
    ]
    for (const importer of actionHooks) {
      const sourceText = ts.sys.readFile(importer) ?? ''
      const targets = getModuleSpecifiers(sourceText, importer)
        .map((specifier) => resolveModuleTarget(importer, specifier))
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
