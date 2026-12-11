import { useEffect, useState } from 'react'
import { api, formatTime, type LiveStatus } from '../api'
import HlsPlayer from '../HlsPlayer'

// Plays the channel feed, the same stream the website, TV apps and restreams carry, logo included.
function PreviewPage() {
  const [live, setLive] = useState<LiveStatus | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const load = () => api<LiveStatus>('/live')
      .then((state) => { setLive(state); setError(false) })
      .catch(() => setError(true))
    void load()
    const timer = window.setInterval(load, 5000)
    return () => window.clearInterval(timer)
  }, [])

  const playing = live?.nowPlaying?.itemTitle ?? live?.nowPlaying?.slotTitle
  const source = !live ? '—'
    : live.isLive ? `LIVE · ${live.title}`
    : playing ? `PLAYLIST · ${playing}`
    : 'OFF AIR · SLATE'

  return (
    <main className="studio-page">
      <header className="studio-heading">
        <div>
          <div className="eyebrow">GGTV STUDIO <span>/</span> PREVIEW</div>
          <h1>Preview</h1>
        </div>
        <div className={live?.isLive ? 'on-air-badge live' : 'on-air-badge'}>
          <span className="status-light" /> {live?.isLive ? `ON AIR SINCE ${formatTime(live.startedAt!)}` : 'OFF AIR'}
        </div>
      </header>

      <section className="monitor-panel program">
        <div className="monitor-header"><span>CHANNEL OUTPUT · WHAT EVERY APP SEES</span><small>{source}</small></div>
        {live ? <HlsPlayer src={live.hlsUrl} channelName="Channel output" /> : <div className="player-frame" />}
        <p className="monitor-source">{error ? 'Could not reach the server.' : `HLS: ${live?.hlsUrl ?? '—'}`}</p>
      </section>
    </main>
  )
}

export default PreviewPage
