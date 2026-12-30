import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ActionButton, DialogSurface, FieldLabel, Panel } from './index'

describe('shared UI primitive contracts', () => {
  it('defaults action buttons to non-submit behavior and exposes variants', () => {
    const markup = renderToStaticMarkup(
      <ActionButton variant="primary">Save</ActionButton>,
    )

    expect(markup).toContain('type="button"')
    expect(markup).toContain('data-ui-component="action-button"')
    expect(markup).toContain('data-variant="primary"')
  })

  it('passes interaction and disabled state through to the native button', () => {
    const onClick = vi.fn()
    const element = ActionButton({
      children: 'Save',
      onClick,
      disabled: true,
      type: 'submit',
      variant: 'primary',
    })

    expect(element.props.onClick).toBe(onClick)
    expect(element.props.disabled).toBe(true)
    expect(element.props.type).toBe('submit')
  })

  it('preserves native label association', () => {
    const markup = renderToStaticMarkup(
      <FieldLabel htmlFor="fuel-amount">Amount</FieldLabel>,
    )

    expect(markup).toContain('for="fuel-amount"')
    expect(markup).toContain('data-ui-component="field-label"')
  })

  it('provides a semantic panel boundary', () => {
    const markup = renderToStaticMarkup(
      <Panel className="driver-state-panel">Shift</Panel>,
    )

    expect(markup).toContain('<section')
    expect(markup).toContain('data-ui-component="panel"')
    expect(markup).toContain('class="driver-state-panel"')
  })

  it('provides an accessible dialog surface without owning dismissal behavior', () => {
    const markup = renderToStaticMarkup(
      <DialogSurface labelledBy="dialog-title" className="fuel-form-surface">
        <h2 id="dialog-title">Fuel</h2>
      </DialogSurface>,
    )

    expect(markup).toContain('role="dialog"')
    expect(markup).toContain('aria-modal="true"')
    expect(markup).toContain('aria-labelledby="dialog-title"')
    expect(markup).toContain('data-ui-component="dialog-surface"')
  })
})
