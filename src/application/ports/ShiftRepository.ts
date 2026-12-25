import type { Shift } from '../../domain/shift/Shift'
import type { EntityId } from '../../domain/shared/EntityId'

export interface ShiftRepository {
  getActive(): Promise<Shift | null>
  getById(id: EntityId): Promise<Shift | null>
  save(shift: Shift): Promise<void>
}
