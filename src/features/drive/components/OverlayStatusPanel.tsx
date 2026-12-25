interface Props {
  running: boolean
  permission: boolean
  busy: boolean
  onEnable: () => void
}

export function OverlayStatusPanel({
  running,
  permission,
  busy,
  onEnable,
}: Props) {
  return (
    <div className="overlay-panel overlay-panel-compact">
      <strong>Floating driver bar</strong>
      <span>
        {running
          ? 'Active'
          : permission
            ? 'Permission available · Not started'
            : 'Optional · Permission needed'}
      </span>
      {!running && (
        <button
          className="overlay-control-button"
          type="button"
          onClick={onEnable}
          disabled={busy}
        >
          {busy ? 'Please wait…' : permission ? 'Start' : 'Enable'}
        </button>
      )}
    </div>
  )
}
