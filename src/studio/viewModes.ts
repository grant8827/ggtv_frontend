import { Columns2, Columns3, LayoutGrid, LayoutPanelLeft, PictureInPicture2 } from 'lucide-react'
import type { LayoutMode } from './programCompositor'

// The views a layout can switch between, live, without interrupting the output.
export const VIEW_MODES: { mode: LayoutMode; label: string; icon: typeof Columns2 }[] = [
  { mode: 'split', label: 'Split screen (2)', icon: Columns2 },
  { mode: 'pip', label: 'Corner screen (2)', icon: PictureInPicture2 },
  { mode: 'trio', label: '3-way, side by side', icon: Columns3 },
  { mode: 'stack', label: '3-way, host left and two stacked', icon: LayoutPanelLeft },
  { mode: 'quad', label: '4-way grid', icon: LayoutGrid },
]
