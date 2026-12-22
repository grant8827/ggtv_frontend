import { createContext, useContext } from 'react'
import type { ChatStatus } from '../chat'
import type { LogoSettings, Playlist, ScheduleEntry, StudioLive } from '../api'
import type { Layout, LayoutMode, LogoCorner, Source } from './programCompositor'
import type { DepartedGuest, GuestControl, GuestInfo } from './guestLink'
import type { useSwitcherOutput } from './useSwitcherOutput'
import type { ScreenPicture, VirtualStudioConfig } from './virtualStudio'

export type Switcher = {
  sources: Source[]
  previewSource: Source
  programSource: Source
  selectPreview: (source: Source) => void
  takeProgram: () => void
  transition: string
  setTransition: (mode: string) => void
  duration: number
  setDuration: (ms: number) => void
  isBlack: boolean
  toggleBlack: () => void
  lowerTitle: string
  setLowerTitle: (text: string) => void
  lowerDetail: string
  setLowerDetail: (text: string) => void
  ticker: string
  setTicker: (text: string) => void
  lowerOnAir: boolean
  toggleLower: () => void
  tickerOnAir: boolean
  toggleTicker: () => void
  // The channel logo from Settings → Logo (null until loaded); syncLogo after saving it there.
  logo: LogoSettings | null
  syncLogo: (logo: LogoSettings) => void
  logoOnAir: boolean
  toggleLogo: () => void
  logoCorner: LogoCorner
  setLogoCorner: (corner: LogoCorner) => void
  // The live chat, and its QR code on PROGRAM. Putting the code up opens the chat; taking it down doesn't close it.
  chat: ChatStatus | null
  chatQrOnAir: boolean
  toggleChatQr: () => void
  message: string
  addCapture: (kind: 'camera' | 'screen') => Promise<void>
  reconnectAll: () => Promise<void>
  removeSource: (source: Source) => void
  playlists: Playlist[]
  loadPlaylist: (playlistId: string) => void
  skip: (source: Source) => void
  // Plays or pauses a loaded video (they load paused); mediaPaused says which are paused.
  togglePlay: (source: Source) => void
  mediaPaused: Record<string, boolean>
  playerStatus: Record<string, { text: string; isError?: boolean }>
  // The PROGRAM canvas lives as long as the studio, so the output keeps going between pages.
  programCanvas: HTMLCanvasElement
  output: ReturnType<typeof useSwitcherOutput>
  live: StudioLive | null
  setLive: (live: StudioLive) => void
  // Resolves to an error message, or '' when the camera was added.
  addCamera: (deviceId: string, mode: 'full' | LayoutMode) => Promise<string>
  // Adds a picture (logo, slide, poster) as a source of its own.
  addImage: (file: File) => Promise<void>
  updateLayout: (id: string, patch: Partial<Layout>) => void
  setLayoutSlot: (layoutId: string, slot: number, choice: SlotChoice) => Promise<void>
  // Draws a source (a layout included) into a 1280×720 canvas context, for previews.
  drawSourceFrame: (context: CanvasRenderingContext2D, source: Source) => void
  // The virtual studio settings on air, and applying new ones (they take effect on the next frame).
  virtualStudio: VirtualStudioConfig
  applyVirtualStudio: (config: VirtualStudioConfig) => void
  // The camera source the virtual studio applies to ('' when there is no camera).
  presenterOf: (config: VirtualStudioConfig) => string
  // The picture for the screen inside a 3D set (null = show the logo).
  screenPictureOf: (config: VirtualStudioConfig) => ScreenPicture
  // A source's playing video element, for previews.
  videoFor: (id: string) => HTMLVideoElement | undefined
  guests: GuestInfo[]
  // Guests who left in the last few seconds, shown as disconnected.
  departedGuests: DepartedGuest[]
  guestLinkOpen: boolean
  removeGuest: (guestId: string) => void
  // Mute / camera off, or ask the guest to turn them back on (their choice).
  controlGuest: (guestId: string, action: GuestControl) => void
  // Source ids ("guest-…") of guests on PROGRAM.
  onAirGuests: Set<string>
  putGuestOnAir: (guestId: string) => void
  takeGuestOffAir: (guestId: string) => void
  moveGuestToScreen: (guestId: string, layoutId: string, slot: number) => void
  spotlightGuest: (guestId: string) => void
  liveBusy: boolean
  goLive: () => Promise<void>
  endBroadcast: () => Promise<void>
  schedule: ScheduleEntry[]
  automation: Automation
  setAutomation: (patch: Partial<Automation>) => void
  automationStatus: AutomationStatus
}

// What a layout screen can be changed to (right-click on a screen).
export type SlotChoice =
  | { kind: 'camera'; deviceId: string }
  | { kind: 'screen' }
  | { kind: 'image'; file: File }
  | { kind: 'source'; id: string }
  | { kind: 'empty' }

export type Automation = {
  on: boolean
  // Plays whenever no scheduled show is on, and resumes where it paused.
  fillPlaylistId: string
  // The input that scheduled live shows cut to (a camera or screen share).
  liveSourceId: string
}

export type AutomationStatus = {
  mode: 'off' | 'idle' | 'fill' | 'playlist' | 'live' | 'break'
  text: string
  slotId: string | null
  warning: string | null
}

export const SwitcherContext = createContext<Switcher | null>(null)

export function useSwitcher() {
  const switcher = useContext(SwitcherContext)
  if (!switcher) throw new Error('useSwitcher must be used inside SwitcherProvider')
  return switcher
}
