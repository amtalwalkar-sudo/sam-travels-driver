import { DriverOperationsEngine } from '../application/driver-operations/DriverOperationsEngine'
import { formatBusinessTimestamp } from '../domain/shared/BusinessTime'
import { NativeOverlayDriverStateRepository } from './NativeOverlayDriverStateRepository'
import { executeOverlayCommand, type OverlayCommand } from './commands'

declare global {
  interface Window {
    NativeOverlayBridge: {
      onEngineReady(): void
      onEngineResult(requestId: string, resultJson: string): void
    }
    SamTravelsOverlayEngine: {
      execute(requestId: string, commandJson: string): void
    }
  }
}

const engine = new DriverOperationsEngine(
  new NativeOverlayDriverStateRepository(),
)

window.SamTravelsOverlayEngine = {
  async execute(requestId: string, commandJson: string) {
    try {
      const command = JSON.parse(commandJson) as OverlayCommand
      const result = await executeOverlayCommand(
        engine,
        command,
        formatBusinessTimestamp(),
      )
      window.NativeOverlayBridge.onEngineResult(
        requestId,
        JSON.stringify(result),
      )
    } catch (error) {
      window.NativeOverlayBridge.onEngineResult(
        requestId,
        JSON.stringify({
          ok: false,
          reason:
            error instanceof Error ? error.message : 'driver-operation-failed',
        }),
      )
    }
  },
}

window.NativeOverlayBridge.onEngineReady()
