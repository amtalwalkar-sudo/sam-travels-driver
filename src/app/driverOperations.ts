import { DriverOperationsEngine } from '../application/driver-operations/DriverOperationsEngine'
import { createDriverStateRepository } from '../infrastructure/persistence/createDriverStateRepository'

/** One engine instance shared by the PWA application surface. */
export const driverOperations = new DriverOperationsEngine(
  createDriverStateRepository(),
)
