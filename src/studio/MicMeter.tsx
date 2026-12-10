import { useEffect, useRef, type ReactNode } from 'react'
import { Mic, MicOff, Volume2 } from 'lucide-react'
import { useSwitcher } from './switcherContext'

// Meter scale: -48 dBFS (empty) to 0 dBFS (full), in segments; green to -18, amber to -6, red above.
const SEGMENTS = 24
const FLOOR_DB = -48
const segmentDb = (index: number) => FLOOR_DB + ((index + 1) / SEGMENTS) * -FLOOR_DB
const colourOf = (db: number) => (db > -6 ? 'red' : db > -18 ? 'amber' : 'green')
// The bar falls back this fast (dB per second); the peak marker holds for a moment first.
const FALL_DB_PER_SECOND = 30
const PEAK_HOLD_MS = 1200

// A broadcast-style segment meter with a peak hold. `level` is read every frame (0 to 1).
function LevelMeter({ label, icon, on, level, title }: { label: string; icon: ReactNode; on: boolean; level: () => number; title: string }) {
  const segments = useRef<(HTMLSpanElement | null)[]>([])
  const readout = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let frame = 0
    let shown = FLOOR_DB
    let peak = FLOOR_DB
    let peakAt = 0
    let last = performance.now()
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const now = performance.now()
      const value = on ? level() : 0
      const db = value > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(value)) : FLOOR_DB
      shown = Math.max(db, shown - FALL_DB_PER_SECOND * ((now - last) / 1000))
      last = now
      if (db >= peak || now - peakAt > PEAK_HOLD_MS) {
        peak = db
        peakAt = now
      }
      const peakIndex = Math.round(((peak - FLOOR_DB) / -FLOOR_DB) * SEGMENTS) - 1
      segments.current.forEach((segment, index) => {
        if (!segment) return
        const lit = segmentDb(index) <= shown || index === peakIndex
        segment.className = lit ? `mic-meter-segment lit ${colourOf(segmentDb(index))}` : 'mic-meter-segment'
      })
      if (readout.current) readout.current.textContent = on ? (peak <= FLOOR_DB ? '−∞' : `${Math.round(peak)}`) : 'OFF'
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [level, on])

  return (
    <div className={on ? 'mic-meter' : 'mic-meter off'} role="meter" aria-label={`${label} level`} title={title}>
      {icon}
      <span className="mic-meter-label">{label}</span>
      <div className="mic-meter-bar">
        {Array.from({ length: SEGMENTS }, (_, index) => <span key={index} ref={(element) => { segments.current[index] = element }} className="mic-meter-segment" />)}
      </div>
      <span className="mic-meter-readout" ref={readout}>{on ? '−∞' : 'OFF'}</span>
    </div>
  )
}

// The studio mic's input level and the level of everything going on air, side by side.
function MicMeter() {
  const { output } = useSwitcher()
  return (
    <div className="level-meters">
      <LevelMeter
        label="MIC"
        icon={output.micOn ? <Mic size={13} /> : <MicOff size={13} />}
        on={output.micOn}
        level={output.micLevel}
        title={output.micOn ? 'Microphone level. Keep loud speech in the amber; red means it is too loud.' : 'The microphone is off'}
      />
      <LevelMeter
        label="SOUND"
        icon={<Volume2 size={13} />}
        on
        level={output.programLevel}
        title="Everything going on air: the mic, playlist videos, guests and shared screens. Keep peaks out of the red."
      />
    </div>
  )
}

export default MicMeter
