export function AppHeader() {
  return (
    <header className="app-header">
      <div>
        <p className="eyebrow">SAM TRAVELS</p>
        <h1>Driver workspace</h1>
      </div>
      <span className="connection-state">
        <span className="status-dot" />
        Offline ready
      </span>
    </header>
  )
}
