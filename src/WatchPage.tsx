import { useEffect, useState } from 'react'
import HlsPlayer from './HlsPlayer'
import { api, formatTime, type LiveStatus } from './api'

const localStream = import.meta.env.VITE_GGTV_HLS_URL ?? 'http://localhost:8080/live/demo.m3u8'

const channels = [
  { id: '01', name: 'GGTV Live', detail: 'MAIN FEED', stream: localStream },
]

function WatchPage() {
  const selectedId = channels[0].id
  const [live, setLive] = useState<LiveStatus | null>(null)
  const [offline, setOffline] = useState(false)
  const selectedChannel = channels.find((channel) => channel.id === selectedId) ?? channels[0]
  const isMainChannel = selectedChannel.id === channels[0].id
  // The main feed's HLS address comes from the backend (HLS_BASE_URL) once it responds.
  const channelStream = isMainChannel ? live?.hlsUrl ?? selectedChannel.stream : selectedChannel.stream
  const streamUrl = channelStream

  useEffect(() => {
    function refresh() {
      api<LiveStatus>('/live')
        .then((status) => { setLive(status); setOffline(false) })
        .catch(() => { setLive(null); setOffline(true) })
    }
    refresh()
    const timer = window.setInterval(refresh, 15000)
    return () => window.clearInterval(timer)
  }, [])

  const mainSource = isMainChannel ? live?.source : undefined
  // The main feed shows the same screens as the apps when there's nothing to play.
  const slate = !isMainChannel
    ? undefined
    : !live
      ? offline ? { title: 'NO CONNECTION', detail: 'Check your internet connection.' } : { title: 'TUNING IN', detail: '' }
      : live.source === 'off' ? { title: 'OFF AIR', detail: 'GGTV will be back soon.' } : undefined
  const heading = mainSource === 'live'
    ? live!.title
    : mainSource === 'playlist' ? live!.nowPlaying?.slotTitle ?? selectedChannel.name : selectedChannel.name
  const subheading = mainSource === 'live'
    ? live!.description || 'Live feed from the GGTV origin'
    : mainSource === 'playlist'
      ? `Now playing: ${live!.nowPlaying?.itemTitle ?? 'scheduled programming'}`
      : 'Live feed from the GGTV origin'

  // Under what's playing, like the apps: the one item on next today, worked out by the server.
  const upNext = isMainChannel ? live?.upNext ?? null : null
  const note = !live
    ? offline ? null : 'Connecting to the GGTV channel…'
    : live.source === 'live'
      ? `On air since ${formatTime(live.startedAt ?? new Date().toISOString())}.`
      : live.source === 'off' ? 'The channel is currently off air.' : null

  return (
    <main className="page-wrap watch-page">
      <div className="eyebrow"><span className="live-dot" /> GGTV BROADCAST NETWORK</div>
      <div className="page-heading">
        <div>
          <h1>(GGTV) <span className="heading-accent">Good Gospel Television</span></h1>
          <p>For your everyday living.</p>
        </div>
      </div>

      <div className="watch-layout">
        <section className="viewer-column" aria-label="Live channel player">
          <HlsPlayer src={slate ? '' : streamUrl} channelName={selectedChannel.name} slate={slate} viewer />
          <div className="player-meta">
            <div>
              <h2>{heading}</h2>
              <p>{subheading}</p>
            </div>
            <span className={mainSource === 'live' ? 'signal-badge on-air' : mainSource === 'playlist' ? 'signal-badge on-schedule' : 'signal-badge'}>
              {mainSource ? { live: 'ON AIR', playlist: 'NOW PLAYING', off: 'OFF AIR' }[mainSource] : 'CONNECTING'}
            </span>
          </div>

          {upNext && (
            <div className="up-next">
              <div className="channel-code">UP NEXT{upNext.start ? ` · ${formatTime(upNext.start)}` : ''}</div>
              <strong>{upNext.title}</strong>
            </div>
          )}
          {note && <p className="viewer-note">{note}</p>}
        </section>
      </div>
    </main>
  )
}

export default WatchPage