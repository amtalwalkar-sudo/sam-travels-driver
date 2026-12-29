import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import TimelineLocation from './TimelineLocation'

describe('TimelineLocation', () => {
  it('shows the frozen two-line address instead of coordinates when resolved', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          id: 'snapshot-1',
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: 12,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
          addressStatus: 'resolved',
          address: {
            primaryAddress: 'LBS Marg',
            secondaryAddress: 'Ghatkopar West, Mumbai',
            formattedAddress: 'LBS Marg, Ghatkopar West, Mumbai, Maharashtra',
          },
        }}
      />,
    )

    expect(html).toContain('Approximate mapped address')
    expect(html).toContain('LBS Marg')
    expect(html).toContain('Ghatkopar West, Mumbai')
    expect(html).toContain('Full address')
    expect(html).not.toContain('19.07600')
  })

  it('keeps coordinates visible while the address is pending', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          id: 'snapshot-2',
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: 12,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
          addressStatus: 'pending',
        }}
      />,
    )

    expect(html).toContain('19.07600, 72.87770')
    expect(html).toContain('Address pending')
    expect(html).toContain('GPS accuracy ±12 m')
  })

  it('discloses when the provider returned a nearby mapped address', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          id: 'snapshot-3',
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: 12,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
          addressStatus: 'resolved',
          address: {
            primaryAddress: 'LBS Marg',
            secondaryAddress: 'Ghatkopar West, Mumbai',
            matchDistanceMeters: 80,
          },
        }}
      />,
    )

    expect(html).toContain('Nearest mapped address is 80 m from this GPS point')
  })

  it('qualifies mapped addresses when GPS accuracy is poor', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          id: 'snapshot-poor-accuracy',
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: 850,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
          addressStatus: 'resolved',
          address: {
            primaryAddress: 'LBS Marg',
            secondaryAddress: 'Ghatkopar West, Mumbai',
          },
        }}
      />,
    )

    expect(html).toContain('Approximate mapped address')
    expect(html).toContain('GPS accuracy ±850 m')
  })

  it('states when GPS accuracy is unavailable', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          id: 'snapshot-unknown-accuracy',
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: null,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
          addressStatus: 'resolved',
          address: {
            primaryAddress: 'LBS Marg',
            secondaryAddress: 'Ghatkopar West, Mumbai',
          },
        }}
      />,
    )

    expect(html).toContain('Approximate mapped address')
    expect(html).toContain('GPS accuracy unavailable')
  })

  it('keeps legacy snapshots without address metadata readable', () => {
    const html = renderToStaticMarkup(
      <TimelineLocation
        location={{
          latitude: 19.076,
          longitude: 72.8777,
          accuracyMeters: null,
          capturedAt: '2026-12-26T06:00:00.000+05:30',
        }}
      />,
    )

    expect(html).toContain('19.07600, 72.87770')
    expect(html).toContain('Address unavailable')
  })
})
