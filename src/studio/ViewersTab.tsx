import { useCallback, useEffect, useState } from 'react'
import { BarChart3, Clock, Eye, MapPin, MonitorSmartphone, Users } from 'lucide-react'
import { api, errorMessage, type ViewerPlace, type ViewerReport, type ViewerSession } from '../api'

const RANGES = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]

const countryNames = new Intl.DisplayNames(undefined, { type: 'region' })

// Kingston, Kingston reads better as Kingston.
const areaName = ({ city, region }: ViewerPlace) => [city, region === city ? '' : region].filter(Boolean).join(', ')

// "JM" as flag letters is 🇯🇲. Windows has no flag pictures and shows the letters JM instead.
const flag = (country: string) => String.fromCodePoint(...[...country].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65))

function Country({ code }: { code: string }) {
  if (!isCountry(code)) return <>Unknown</>
  return <span className="viewer-country"><span className="viewer-flag" aria-hidden="true">{flag(code)}</span>{countryNames.of(code) ?? code}</span>
}

function watchTime(minutes: number) {
  if (minutes < 1) return 'Under 1 min'
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = Math.floor(minutes / 60)
  return `${hours.toLocaleString()} h ${Math.round(minutes % 60)} min`
}

const isCountry = (code: string) => /^[A-Z]{2}$/.test(code)
// How many different countries, leaving out viewers whose country isn't known.
const countriesIn = (codes: string[]) => new Set(codes.filter(isCountry)).size
// Under 1% shows as such rather than 0%.
const percent = (part: number, whole: number) => {
  const value = whole ? (part / whole) * 100 : 0
  return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`
}

function CountryTable({ countries, viewers }: { countries: ViewerReport['countries']; viewers: number }) {
  return (
    <div className="viewer-table-wrap">
      <table className="viewer-table">
        <thead><tr><th>Country</th><th>Viewers</th><th>Share of viewers</th><th>Watch time</th></tr></thead>
        <tbody>
          {countries.map((row) => (
            <tr key={row.country || 'unknown'}>
              <td><Country code={row.country} /></td>
              <td>{row.viewers.toLocaleString()}</td>
              <td>
                <span className="viewer-share">
                  <span className="viewer-share-track" aria-hidden="true"><span className="viewer-share-fill" style={{ width: `${viewers ? Math.min(100, (row.viewers / viewers) * 100) : 0}%` }} /></span>
                  <small>{percent(row.viewers, viewers)}</small>
                </span>
              </td>
              <td>{watchTime(row.minutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const sessionMinutes = (session: ViewerSession) => (Date.parse(session.lastSeenAt) - Date.parse(session.startedAt)) / 60000

const moment = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// Noon keeps a calendar date on its own day in every time zone.
const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00`).toLocaleDateString([], options)

function DailyChart({ daily }: { daily: ViewerReport['daily'] }) {
  const [active, setActive] = useState<number | null>(null)
  const most = Math.max(1, ...daily.map((day) => day.viewers))
  const shown = active === null ? null : daily[active]
  // About seven dates fit under the chart.
  const labelEvery = Math.ceil(daily.length / 7)

  return (
    <div className="viewer-chart">
      <p className="viewer-chart-readout" aria-live="polite">
        {shown
          ? <><strong>{shown.viewers.toLocaleString()}</strong> viewer{shown.viewers === 1 ? '' : 's'} · {dayLabel(shown.date, { weekday: 'long', month: 'short', day: 'numeric' })}</>
          : <>Busiest day: <strong>{Math.max(...daily.map((day) => day.viewers)).toLocaleString()}</strong> viewers. Point at a bar for that day.</>}
      </p>
      <div className="viewer-bars" style={{ gap: daily.length > 40 ? 0 : 2 }} onPointerLeave={() => setActive(null)}>
        {daily.map((day, index) => (
          <div
            key={day.date}
            className={active === index ? 'viewer-bar-slot active' : 'viewer-bar-slot'}
            role="img"
            tabIndex={0}
            aria-label={`${dayLabel(day.date, { month: 'short', day: 'numeric' })}: ${day.viewers} viewers`}
            onPointerEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            onBlur={() => setActive(null)}
          >
            <span className="viewer-bar" style={{ height: `${(day.viewers / most) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="viewer-bar-labels" aria-hidden="true">
        {daily.map((day, index) => (daily.length - 1 - index) % labelEvery === 0 && (
          <span key={day.date} style={{ left: `${((index + 0.5) / daily.length) * 100}%` }}>{dayLabel(day.date, { month: 'short', day: 'numeric' })}</span>
        ))}
      </div>
    </div>
  )
}

function SessionTable({ sessions, live = false }: { sessions: ViewerSession[]; live?: boolean }) {
  return (
    <div className="viewer-table-wrap">
      <table className="viewer-table">
        <thead>
          <tr><th>Country</th><th>Area</th><th>Watching on</th><th>Started</th><th>{live ? 'Watching for' : 'Watched'}</th></tr>
        </thead>
        <tbody>
          {sessions.map((session) => (
            <tr key={session.id}>
              <td><Country code={session.country} /></td>
              <td>{areaName(session) || '—'}</td>
              <td>{session.device}</td>
              <td>{moment(session.startedAt)}</td>
              <td>{watchTime(sessionMinutes(session))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ViewersTab() {
  const [days, setDays] = useState(7)
  const [now, setNow] = useState<ViewerSession[] | null>(null)
  const [report, setReport] = useState<ViewerReport | null>(null)
  const [loadedDays, setLoadedDays] = useState(0)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const load = () => api<ViewerSession[]>('/studio/viewers/now').then(setNow).catch((caught) => setMessage(errorMessage(caught)))
    void load()
    const timer = window.setInterval(() => void load(), 10000)
    return () => window.clearInterval(timer)
  }, [])

  const loadReport = useCallback((isCurrent: () => boolean) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    api<ViewerReport>(`/studio/viewers?days=${days}&timeZone=${encodeURIComponent(timeZone)}`)
      .then((next) => {
        if (!isCurrent()) return
        setReport(next)
        setLoadedDays(days)
        setMessage('')
      })
      .catch((caught) => isCurrent() && setMessage(errorMessage(caught)))
  }, [days])

  useEffect(() => {
    let current = true
    loadReport(() => current)
    const timer = window.setInterval(() => loadReport(() => current), 60000)
    return () => {
      current = false
      window.clearInterval(timer)
    }
  }, [loadReport])

  return (
    <>
      {message && <p className="form-error" role="alert">{message}</p>}

      <section className="control-panel">
        <div className="control-panel-heading"><h2>
          <Eye size={14} /> Watching now: {now ? now.length.toLocaleString() : '…'}
          {now?.length ? (() => {
            const count = countriesIn(now.map((session) => session.country))
            return count ? ` from ${count.toLocaleString()} ${count === 1 ? 'country' : 'countries'}` : ''
          })() : ''}
        </h2><span>UPDATES EVERY 10 SECONDS</span></div>
        {now?.length
          ? <SessionTable sessions={now} live />
          : <p className="empty-note">{now ? 'Nobody is watching right now. New viewers appear about 15 seconds after they tune in.' : 'Loading viewers…'}</p>}
      </section>

      <div className="viewer-ranges" role="group" aria-label="Time period">
        {RANGES.map((range) => (
          <button key={range.days} type="button" className={days === range.days ? 'button button-primary' : 'button button-muted'} aria-pressed={days === range.days} onClick={() => setDays(range.days)}>
            {range.label.toUpperCase()}
          </button>
        ))}
      </div>

      {!report && !message && <p className="empty-note">Loading analytics…</p>}

      {report && (
        <div className={loadedDays === days ? undefined : 'viewer-loading'}>
          <div className="stat-grid">
            <section className="stat-card"><span className="stat-label"><Users size={13} /> VIEWERS</span><strong>{report.viewers.toLocaleString()}</strong><small>Different devices and connections</small></section>
            <section className="stat-card"><span className="stat-label"><Eye size={13} /> VISITS</span><strong>{report.visits.toLocaleString()}</strong><small>Times someone tuned in</small></section>
            <section className="stat-card"><span className="stat-label"><Clock size={13} /> WATCH TIME</span><strong>{watchTime(report.minutes)}</strong><small>All viewers added together</small></section>
            <section className="stat-card"><span className="stat-label"><BarChart3 size={13} /> MOST AT ONCE</span><strong>{report.mostAtOnce.toLocaleString()}</strong><small>Watching at the same time</small></section>
          </div>

          {report.visits === 0 ? (
            <p className="empty-note viewer-empty">No viewers recorded in this period yet.</p>
          ) : (
            <>
              {report.daily.length > 1 && (
                <section className="control-panel dash-section">
                  <div className="control-panel-heading"><h2><BarChart3 size={14} /> Viewers per day</h2><span>LAST {report.daily.length} DAYS</span></div>
                  <DailyChart daily={report.daily} />
                </section>
              )}

              <section className="control-panel dash-section">
                <div className="control-panel-heading">
                  <h2><MapPin size={14} /> Countries: {countriesIn(report.countries.map((row) => row.country)).toLocaleString()}</h2>
                  <span>VIEWERS IN EACH COUNTRY · ESTIMATED</span>
                </div>
                <CountryTable countries={report.countries} viewers={report.viewers} />
              </section>

              <div className="viewer-columns dash-section">
                <section className="control-panel">
                  <div className="control-panel-heading"><h2><MapPin size={14} /> Where they watch</h2><span>ESTIMATED</span></div>
                  <div className="viewer-table-wrap">
                    <table className="viewer-table">
                      <thead><tr><th>Country</th><th>Area</th><th>Viewers</th><th>Watch time</th></tr></thead>
                      <tbody>
                        {report.places.map((place) => (
                          <tr key={`${place.country}|${place.region}|${place.city}`}><td><Country code={place.country} /></td><td>{areaName(place) || '—'}</td><td>{place.viewers.toLocaleString()}</td><td>{watchTime(place.minutes)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section className="control-panel">
                  <div className="control-panel-heading"><h2><MonitorSmartphone size={14} /> What they watch on</h2><span>WEBSITE AND APPS</span></div>
                  <div className="viewer-table-wrap">
                    <table className="viewer-table">
                      <thead><tr><th>Device</th><th>Viewers</th><th>Watch time</th></tr></thead>
                      <tbody>
                        {report.devices.map((row) => (
                          <tr key={row.device}><td>{row.device}</td><td>{row.viewers.toLocaleString()}</td><td>{watchTime(row.minutes)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              <section className="control-panel dash-section">
                <div className="control-panel-heading"><h2><Users size={14} /> Visits</h2><span>{report.visits > report.recent.length ? `LATEST ${report.recent.length} OF ${report.visits.toLocaleString()}` : 'NEWEST FIRST'}</span></div>
                <SessionTable sessions={report.recent} />
              </section>
            </>
          )}
        </div>
      )}

      <p className="settings-hint viewer-notes">
        Counts the website and the GGTV apps while the channel is on air. Cable, YouTube and Facebook viewers aren't included.
        Locations are estimates: usually the right country, but the town can be wrong, especially on mobile data or a VPN.
        Identical devices on one connection can count as one viewer. Viewers' IP addresses are not saved, and records are deleted after 90 days.
        {' '}<a href="https://db-ip.com" target="_blank" rel="noreferrer">IP Geolocation by DB-IP</a>
      </p>
    </>
  )
}

export default ViewersTab
