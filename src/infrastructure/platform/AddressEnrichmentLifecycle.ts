import { Capacitor } from '@capacitor/core'
import { Network } from '@capacitor/network'
import type { PluginListenerHandle } from '@capacitor/core'

export interface AddressEnrichmentRunner {
  processPending(): Promise<void>
}

/** Event-driven connectivity and foreground triggers; deliberately no polling. */
export class AddressEnrichmentLifecycle {
  private started = false
  private connected = false
  private networkListener: PluginListenerHandle | null = null

  constructor(private readonly runner: AddressEnrichmentRunner) {}

  start(): () => void {
    if (this.started) return () => this.stop()
    this.started = true

    if (Capacitor.isNativePlatform()) {
      void Network.getStatus()
        .then((status) => {
          this.connected = status.connected
          if (this.connected && document.visibilityState === 'visible') {
            void this.runner.processPending()
          }
        })
        .catch(() => {
          this.connected = false
        })
      void Network.addListener('networkStatusChange', (status) => {
        this.connected = status.connected
        if (this.connected && document.visibilityState === 'visible') {
          void this.runner.processPending()
        }
      }).then((listener) => {
        if (this.started) this.networkListener = listener
        else void listener.remove()
      }).catch(() => {
        // Browser/native network events remain the fallback trigger.
      })
    } else {
      this.connected = typeof navigator !== 'undefined' && navigator.onLine
      window.addEventListener('online', this.handleOnline)
      window.addEventListener('offline', this.handleOffline)
      if (this.connected && document.visibilityState === 'visible') {
        void this.runner.processPending()
      }
    }

    window.addEventListener('focus', this.handleForeground)
    document.addEventListener('visibilitychange', this.handleForeground)
    return () => this.stop()
  }

  request(): Promise<void> {
    return this.checkAndProcess()
  }

  private readonly handleOnline = () => {
    this.connected = true
    if (document.visibilityState === 'visible') {
      void this.runner.processPending()
    }
  }

  private readonly handleOffline = () => {
    this.connected = false
  }

  private readonly handleForeground = () => {
    if (document.visibilityState === 'visible') void this.checkAndProcess()
  }

  private async checkAndProcess(): Promise<void> {
    if (!this.started || document.visibilityState !== 'visible') return
    if (Capacitor.isNativePlatform()) {
      try {
        const status = await Network.getStatus()
        this.connected = status.connected
      } catch {
        this.connected = false
      }
    } else {
      this.connected = typeof navigator !== 'undefined' && navigator.onLine
    }
    if (this.connected) await this.runner.processPending()
  }

  private stop(): void {
    if (!this.started) return
    this.started = false
    window.removeEventListener('online', this.handleOnline)
    window.removeEventListener('offline', this.handleOffline)
    window.removeEventListener('focus', this.handleForeground)
    document.removeEventListener('visibilitychange', this.handleForeground)
    if (this.networkListener) {
      void this.networkListener.remove()
      this.networkListener = null
    }
  }
}
