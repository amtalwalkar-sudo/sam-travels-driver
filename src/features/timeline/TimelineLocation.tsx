import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'

interface Props {
  location: GeoLocationSnapshot | null
}

export default function TimelineLocation({ location }: Props) {
  if (!location) {
    return (
      <p className="timeline-location timeline-location--unavailable">
        GPS snapshot unavailable
      </p>
    )
  }

  const address =
    location.addressStatus === 'resolved' ? location.address : undefined

  return (
    <div className="timeline-location">
      {address ? (
        <>
          <small>
            Approximate mapped address — GPS coordinates remain authoritative
          </small>
          <strong>{address.primaryAddress}</strong>
          {address.secondaryAddress && (
            <span className="timeline-location-secondary">
              {address.secondaryAddress}
            </span>
          )}
          {address.matchDistanceMeters !== undefined &&
            address.matchDistanceMeters > 0 && (
              <small>
                Nearest mapped address is{' '}
                {Math.round(address.matchDistanceMeters)} m from this GPS point
              </small>
            )}
          {address.formattedAddress && (
            <details className="timeline-location-full">
              <summary>Full address</summary>
              <p>{address.formattedAddress}</p>
            </details>
          )}
        </>
      ) : (
        <>
          <strong>
            {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
          </strong>
          <span className="timeline-location-secondary">
            {location.addressStatus === 'pending'
              ? 'Address pending'
              : 'Address unavailable'}
          </span>
        </>
      )}
      {location.accuracyMeters !== null ? (
        <small>GPS accuracy ±{Math.round(location.accuracyMeters)} m</small>
      ) : (
        <small>GPS accuracy unavailable</small>
      )}
    </div>
  )
}
