import { Component, type ReactNode } from 'react'

// Catches a crash in one studio page, so it can't take down the switcher and the broadcast above it.
class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="studio-page">
        <header className="studio-heading"><div><div className="eyebrow">GGTV STUDIO</div><h1>This page had a problem</h1></div></header>
        <p className="empty-note" role="alert">Your output and broadcast are not affected. Open the page again, or use another tab in the sidebar. Don't reload while you are on air.</p>
        <button className="button button-primary" type="button" onClick={() => this.setState({ failed: false })}>OPEN THE PAGE AGAIN</button>
      </main>
    )
  }
}

export default PageErrorBoundary
