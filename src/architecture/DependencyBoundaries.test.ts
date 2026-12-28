import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const sourceRoot = path.resolve(process.cwd(), 'src')

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const absolute = path.join(directory, entry)
    if (statSync(absolute).isDirectory()) return sourceFiles(absolute)
    return /\\.tsx?$/.test(entry) && !/\\.d\\.ts$/.test(entry)
      ? [absolute]
      : []
  })
}

function moduleSpecifiers(source: ts.SourceFile): string[] {
  const specifiers: string[] = []
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return specifiers
}

function resolveLocalImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const compilerOptions: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
  }
  const resolved = ts.resolveModuleName(
    specifier,
    fromFile,
    compilerOptions,
    ts.sys,
  ).resolvedModule?.resolvedFileName
  return resolved ? path.resolve(resolved) : null
}

function layerOf(file: string): string | null {
  const relative = path.relative(sourceRoot, file).split(path.sep)
  return relative.length > 1 ? relative[0] : null
}

function violations(): string[] {
  const failures: string[] = []
  for (const file of sourceFiles(sourceRoot)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const sourceLayer = layerOf(file)
    for (const specifier of moduleSpecifiers(source)) {
      const target = resolveLocalImport(file, specifier)
      if (!target) continue
      const targetLayer = layerOf(target)
      const relativeFile = path.relative(process.cwd(), file)
      const relativeTarget = path.relative(process.cwd(), target)

      if (
        sourceLayer === 'domain' &&
        targetLayer !== 'domain'
      ) {
        failures.push(
          `${relativeFile} imports outside domain: ${relativeTarget}`,
        )
      }
      if (
        sourceLayer === 'application' &&
        !['application', 'domain'].includes(targetLayer ?? '')
      ) {
        failures.push(
          `${relativeFile} imports an outer layer: ${relativeTarget}`,
        )
      }
      if (
        sourceLayer === 'infrastructure' &&
        ['app', 'features'].includes(targetLayer ?? '')
      ) {
        failures.push(
          `${relativeFile} imports presentation/composition: ${relativeTarget}`,
        )
      }
      if (
        sourceLayer === 'features' &&
        targetLayer === 'features' &&
        path.relative(path.dirname(file), target).startsWith('..') &&
        path.relative(sourceRoot, file).split(path.sep)[1] !==
          path.relative(sourceRoot, target).split(path.sep)[1]
      ) {
        failures.push(
          `${relativeFile} imports another feature: ${relativeTarget}`,
        )
      }
    }
  }
  return failures.sort()
}

describe('architectural dependency boundaries', () => {
  it('keeps domain code independent of application, infrastructure, and UI', () => {
    const failures = violations().filter((failure) =>
      failure.includes('imports outside domain'),
    )
    expect(failures).toEqual([])
  })

  it('keeps application code inward-facing', () => {
    const failures = violations().filter((failure) =>
      failure.includes('imports an outer layer'),
    )
    expect(failures).toEqual([])
  })

  it('prevents infrastructure from depending on presentation or composition', () => {
    const failures = violations().filter((failure) =>
      failure.includes('imports presentation/composition'),
    )
    expect(failures).toEqual([])
  })

  it('prevents one feature from importing another feature implementation', () => {
    const failures = violations().filter((failure) =>
      failure.includes('imports another feature'),
    )
    expect(failures).toEqual([])
  })
})
