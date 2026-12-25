import { createElement } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { ResponsiveRegion } from '../layout/ResponsiveLayout'
import { validateResponsiveRegions } from '../layout/ResponsiveLayout'

export interface ShellSlotDefinition {
  id: string
  ownerId: string
  component: ComponentType
  order: number
}

export interface ShellHeaderComposition {
  leading: readonly ShellSlotDefinition[]
  center: readonly ShellSlotDefinition[]
  trailing: readonly ShellSlotDefinition[]
}

export interface AppShellCompositionInput {
  header: ShellHeaderComposition
  globalControls: readonly ShellSlotDefinition[]
  contentRegions: readonly ResponsiveRegion[]
  requiredGlobalControlIds?: readonly string[]
}

export interface AppShellComposition {
  header: ShellHeaderComposition
  globalControls: readonly ShellSlotDefinition[]
  contentRegions: readonly ResponsiveRegion[]
  requiredGlobalControlIds: readonly string[]
}

function validateIdentifier(value: string, label: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(value)) {
    throw new Error(
      `${label} must use lowercase letters, numbers, and hyphens.`,
    )
  }
}

function validateSlots(
  slots: readonly ShellSlotDefinition[],
  region: string,
  allIds: Set<string>,
): void {
  const orders = new Set<number>()
  for (const slot of slots) {
    validateIdentifier(slot.id, 'Shell slot id')
    validateIdentifier(slot.ownerId, 'Shell slot owner id')
    if (!slot.component) {
      throw new Error(`Shell slot ${slot.id} must provide a component.`)
    }
    if (allIds.has(slot.id)) {
      throw new Error(`Duplicate shell slot id: ${slot.id}`)
    }
    if (!Number.isInteger(slot.order) || slot.order < 0) {
      throw new Error('Shell slot order must be a non-negative integer.')
    }
    if (orders.has(slot.order)) {
      throw new Error(`Duplicate shell slot order in ${region}: ${slot.order}`)
    }
    allIds.add(slot.id)
    orders.add(slot.order)
  }
}

/** Validate and snapshot the configurable shell without mutating its inputs. */
export function createShellComposition(
  input: AppShellCompositionInput,
): AppShellComposition {
  const allIds = new Set<string>()
  validateSlots(input.header.leading, 'header-leading', allIds)
  validateSlots(input.header.center, 'header-center', allIds)
  validateSlots(input.header.trailing, 'header-trailing', allIds)
  validateSlots(input.globalControls, 'global-controls', allIds)
  validateResponsiveRegions(input.contentRegions)

  const requiredGlobalControlIds = [
    ...new Set(input.requiredGlobalControlIds ?? []),
  ]
  const availableGlobalControlIds = new Set(
    input.globalControls.map((control) => control.id),
  )
  for (const id of requiredGlobalControlIds) {
    validateIdentifier(id, 'Required global control id')
    if (!availableGlobalControlIds.has(id)) {
      throw new Error(`Required global control is missing: ${id}`)
    }
  }

  return Object.freeze({
    header: Object.freeze({
      leading: Object.freeze([...input.header.leading]),
      center: Object.freeze([...input.header.center]),
      trailing: Object.freeze([...input.header.trailing]),
    }),
    globalControls: Object.freeze([...input.globalControls]),
    contentRegions: Object.freeze([...input.contentRegions]),
    requiredGlobalControlIds: Object.freeze(requiredGlobalControlIds),
  })
}

/** Render a shell slot list in its configured order. */
export function renderShellSlots(
  slots: readonly ShellSlotDefinition[],
): ReactNode[] {
  return [...slots]
    .sort((left, right) => left.order - right.order)
    .map((slot) => createElement(slot.component, { key: slot.id }))
}
