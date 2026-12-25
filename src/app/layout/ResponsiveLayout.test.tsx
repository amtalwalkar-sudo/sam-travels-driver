import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ResponsiveLayout } from './ResponsiveLayout'
describe('ResponsiveLayout', () => {
  it('provides a stable responsive region container for independent feature content', () => {
    const markup = renderToStaticMarkup(
      <ResponsiveLayout>
        <section data-region="primary">Drive</section>
        <section data-region="secondary">Summary</section>
      </ResponsiveLayout>,
    )
    expect(markup).toContain('responsive-layout')
    expect(markup).toContain('data-region="primary"')
    expect(markup).toContain('data-region="secondary"')
  })
})
