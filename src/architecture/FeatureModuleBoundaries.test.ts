import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const featureNames = ['backup', 'drive', 'fuel', 'timeline'] as const
type FeatureName = (typeof featureNames)[number]
const featureRoot = new URL('../features/', import.meta.url)

function sourceFiles(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.name, directory)
    if (entry.isDirectory())
      return sourceFiles(new URL(`${entry.name}/`, directory))
    return /\.(?:ts|tsx)$/.test(entry.name) ? [child] : []
  })
}

function featureOwner(file: URL): FeatureName | null {
  const match = file.pathname.match(
    /\\/features\\/(backup|drive|fuel|timeline)(?:\\/|$)/,
  )
  return (match?.[1] as FeatureName | undefined) ?? null
}

function crossFeatureImports(file: URL): string[] {
  const owner = featureOwner(file)
  if (!owner) return []
  const source = readFileSync(file, 'utf8')
  const imports = source.matchAll(/(?:from\s*|import\s*\()\s*['"]([^'"]+)['"]/g)
  return Array.from(imports, (match) => match[1]).filter(
    (specifier): specifier is string => {
      if (!specifier?.startsWith('.')) return false
      const target = featureOwner(new URL(specifier, file))
      return target !== null && target !== owner
    },
  )
}

describe('independent feature module boundaries', () => {
  it('keeps feature implementation imports inside their owning module', () => {
    const violations = featureNames.flatMap((feature) =>
      sourceFiles(new URL(`${feature}/`, featureRoot)).flatMap((file) =>
        crossFeatureImports(file).map(
          (specifier) => `${file.pathname}: ${specifier}`,
        ),
      ),
    )

    expect(violations).toEqual([])
  })
})

describe('shared UI primitive adoption', () => {
  it('uses shared controls and surfaces across Drive, Fuel, and Timeline', () => {
    const adoption = [
      {
        file: new URL(
          '../features/drive/components/DriverStatePanel.tsx',
          import.meta.url,
        ),
        required: ['ActionButton', 'Panel'],
      },
      {
        file: new URL('../features/fuel/FuelEntryForm.tsx', import.meta.url),
        required: ['ActionButton', 'DialogSurface', 'FieldLabel'],
      },
      {
        file: new URL(
          '../features/timeline/CorrectionEntryForm.tsx',
          import.meta.url,
        ),
        required: ['ActionButton'],
      },
    ]
    const missing = adoption.flatMap(({ file, required }) => {
      const source = readFileSync(file, 'utf8')
      const sharedImport = source.match(
        /import\s+\{([^}]+)\}\s+from\s+["'][^"']*app\/ui["']/,
      )
      const imported = new Set(
        (sharedImport?.[1] ?? '')
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
      )
      return required
        .filter((name) => !imported.has(name))
        .map((name) => `${file.pathname}: missing ${name}`)
    })

    expect(missing).toEqual([])
  })
})
