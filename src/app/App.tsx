export default function App() {
  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">SAM TRAVELS</p>
          <h1>Driver workspace</h1>
        </div>
        <span className="connection-state">
          <span className="status-dot" />
          Ready
        </span>
      </header>

      <section className="welcome-panel" aria-labelledby="welcome-title">
        <p className="eyebrow">DRIVER EDITION</p>
        <h2 id="welcome-title">Your shift starts here.</h2>
        <p>
          Shift, trips, fares and fuel will be managed in one reliable timeline.
          Your work will remain available when you are offline.
        </p>
        <div className="setup-note">
          <strong>Foundation in progress</strong>
          <span>
            The first release is being built around one driver and one vehicle.
          </span>
        </div>
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <span aria-current="page">Drive</span>
        <span>Timeline</span>
        <span>Fuel</span>
        <span>History</span>
      </nav>
    </main>
  )
}
