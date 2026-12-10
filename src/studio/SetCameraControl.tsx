import { Video, ZoomIn, ZoomOut } from 'lucide-react'
import { SET_ANGLES, ZOOM_RANGE, type SetLook } from './virtualStudio'

const ZOOM_STEP = 0.1

// The virtual studio's camera: zoom in and out, and in a 3D set the angle buttons (the camera
// glides to the new angle) and the gentle drift. Used on Go live (changes go straight to air)
// and in the Virtual Studio.
function SetCameraControl({ set, onChange, label = '3D camera', threeD = true }: {
  set: SetLook; onChange: (patch: Partial<SetLook>) => void; label?: string; threeD?: boolean
}) {
  const [min, max] = threeD ? ZOOM_RANGE.set : ZOOM_RANGE.picture
  const zoom = Math.min(max, Math.max(min, set.zoom || 1))
  const zoomTo = (value: number) => onChange({ zoom: Math.round(Math.min(max, Math.max(min, value)) * 100) / 100 })

  return (
    <div className="set-camera" role="group" aria-label={label}>
      <span className="set-camera-label"><Video size={13} /> {label.toUpperCase()}</span>
      {threeD && (
        <div className="set-camera-angles">
          {SET_ANGLES.map((angle) => (
            <button
              key={angle.id}
              type="button"
              className={set.angle === angle.id ? 'transition-option selected' : 'transition-option'}
              aria-pressed={set.angle === angle.id}
              onClick={() => onChange({ angle: angle.id })}
            >{angle.name}</button>
          ))}
        </div>
      )}
      <div className="set-camera-zoom" role="group" aria-label="Zoom">
        <button type="button" className="transition-option" onClick={() => zoomTo(zoom - ZOOM_STEP)} disabled={zoom <= min} aria-label="Zoom out" title="Zoom out">
          <ZoomOut size={13} />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={0.01}
          value={zoom}
          onChange={(event) => zoomTo(Number(event.target.value))}
          aria-label="Zoom"
        />
        <button type="button" className="transition-option" onClick={() => zoomTo(zoom + ZOOM_STEP)} disabled={zoom >= max} aria-label="Zoom in" title="Zoom in">
          <ZoomIn size={13} />
        </button>
        <button type="button" className="set-camera-zoom-value" onClick={() => zoomTo(1)} title="Back to 1× (no zoom)">{zoom.toFixed(1)}×</button>
      </div>
      {threeD && (
        <button
          type="button"
          role="switch"
          aria-checked={set.motion}
          className={set.motion ? 'logo-switch on' : 'logo-switch'}
          onClick={() => onChange({ motion: !set.motion })}
        >
          <span className="logo-switch-track"><span className="logo-switch-knob" /></span>
          <span>Gentle motion</span>
        </button>
      )}
    </div>
  )
}

export default SetCameraControl
