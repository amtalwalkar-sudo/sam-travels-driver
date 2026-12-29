import { AddressEnrichmentManager } from '../application/location-enrichment/AddressEnrichmentManager'
import { GeoapifyReverseGeocodingProvider } from '../infrastructure/geocoding/GeoapifyReverseGeocodingProvider'
import { AddressEnrichmentLifecycle } from '../infrastructure/platform/AddressEnrichmentLifecycle'
import { locationEnrichmentRepository } from './driverOperations'
import { LOCATION_ADDRESS_UPDATED_EVENT } from '../application/ports/LocationEnrichmentEvents'

const provider = new GeoapifyReverseGeocodingProvider(
  import.meta.env.VITE_GEOAPIFY_API_KEY ?? '',
)
const manager = new AddressEnrichmentManager(
  locationEnrichmentRepository,
  provider,
  () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(LOCATION_ADDRESS_UPDATED_EVENT))
    }
  },
)
const lifecycle = new AddressEnrichmentLifecycle(manager)

export function startAddressEnrichment(): () => void {
  return lifecycle.start()
}

/** Fire-and-forget trigger after the parent business record is committed. */
export function requestAddressEnrichment(): void {
  void lifecycle.request().catch(() => {
    // Address enrichment is secondary and cannot affect a committed operation.
  })
}
