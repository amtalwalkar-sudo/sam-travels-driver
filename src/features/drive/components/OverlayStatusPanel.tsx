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
    <div className="overlay-panel">
      <strong>Floating driver bar</strong>
      <span>
        {running
          ? 'The floating bar is active over other apps.'
          : permission
            ? 'The floating bar is not running yet.'
            : 'Allow this permission to keep the driver bar available over other apps.'}
      </span>
      {!running && (
        <button
          className="overlay-control-button"
          type="button"
          onClick={onEnable}
          disabled={busy}
        >
          {busy
            ? 'Please wait…'
            : permission
              ? 'Start floating bar'
              : 'Enable floating bar'}
        </button>
      )}
    </div>
  )
}
