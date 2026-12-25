import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LayoutRegion } from './LayoutRegion'

describe('LayoutRegion', () => {
  it('exposes independently configurable responsive column spans', () => {
    const markup = renderToStaticMarkup(
      <LayoutRegion
        regionId="summary"
        columns={{ mobile: 12, tablet: 6, desktop: 4 }}
      >
        Summary
      </LayoutRegion>,
    )

    expect(markup).toContain('data-region="summary"')
    expect(markup).toContain('--region-mobile:12')
    expect(markup).toContain('--region-tablet:6')
    expect(markup).toContain('--region-desktop:4')
  })

  it('defaults an unspecified region to full width at every breakpoint', () => {
    const markup = renderToStaticMarkup(
      <LayoutRegion regionId="primary">Drive</LayoutRegion>,
    )

    expect(markup).toContain('--region-mobile:12')
    expect(markup).toContain('--region-tablet:12')
    expect(markup).toContain('--region-desktop:12')
  })
})
