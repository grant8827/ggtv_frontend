import { Video } from 'lucide-react'
import { SET_ANGLES, type SetLook } from './virtualStudio'

// The 3D set's virtual camera: angle buttons (the camera glides to the new angle) and the gentle
// drift. Used on Go live (changes go straight to air) and in the Virtual Studio.
function SetCameraControl({ set, onChange, label = '3D camera' }: { set: SetLook; onChange: (patch: Partial<SetLook>) => void; label?: string }) {
  return (
    <div className="set-camera" role="group" aria-label={label}>
      <span className="set-camera-label"><Video size={13} /> {label.toUpperCase()}</span>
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
    </div>
  )
}

export default SetCameraControl
