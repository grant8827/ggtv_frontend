import { useEffect, useState } from 'react'
import HlsPlayer from './HlsPlayer'
import { api, formatDay, formatTime, type LiveStatus, type ScheduleEntry } from './api'

const localStream = import.meta.env.VITE_GGTV_HLS_URL ?? 'http://localhost:8080/live/demo.m3u8'

const channels = [
  { id: '01', name: 'GGTV Live', detail: 'MAIN FEED', stream: localStream },
]

function WatchPage() {
  const selectedId = channels[0].id
  const [live, setLive] = useState<LiveStatus | null>(null)
  const [offline, setOffline] = useState(false)
  const [schedule, setSchedule] = useState<ScheduleEntry[] | null>(null)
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
      api<ScheduleEntry[]>('/schedule').then(setSchedule).catch(() => setSchedule(null))
    }
    refresh()
    const timer = window.setInterval(refresh, 15000)
    return () => window.clearInterval(timer)
  }, [])

  const now = new Date().toISOString()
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

  // Under what's playing, like the apps: the playlist's next video, else the next programme in the guide.
  const playing = mainSource === 'playlist' ? live!.nowPlaying : null
  const nextVideo = playing?.upcoming?.[0] ?? (playing?.nextItemTitle ? { title: playing.nextItemTitle, start: null } : null)
  const nextShow = schedule?.find((entry) => entry.start > now) ?? null
  const upNext = nextVideo
    ? { title: nextVideo.title, start: nextVideo.start, description: '', isVideo: true }
    : nextShow ? { title: nextShow.title, start: nextShow.start, description: nextShow.description ?? '', isVideo: false } : null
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

          <div className="up-next">
            <div className="channel-code">
              UP NEXT{upNext?.start ? ` · ${upNext.isVideo ? '' : `${formatDay(upNext.start).toUpperCase()} · `}${formatTime(upNext.start)}` : ''}
            </div>
            {upNext ? (
              <>
                <strong>{upNext.title}</strong>
                {upNext.description && <p>{upNext.description}</p>}
              </>
            ) : (
              <p>Check back soon for the next program.</p>
            )}
          </div>
          {note && <p className="viewer-note">{note}</p>}
        </section>
      </div>
    </main>
  )
}

export default WatchPage