import { useCallback, useEffect, useRef, useState } from 'react'

// personId is null for messages from the studio.
export type ChatMessage = { id: string; at: string; personId: string | null; name: string; text: string; studio: boolean }

export type ChatStatus = { open: boolean; viewers: number }

// The studio removed this person, or this studio sign-in is no longer allowed.
export const CHAT_BLOCKED = 4001
export const CHAT_FULL = 4004

// Keeps a chat connection open, reconnecting when it drops (phones lose signal, the server restarts).
export function useChatSocket<Message>(path: string, onMessage: (message: Message, send: (message: unknown) => void) => void, onClosed: (code: number) => void) {
  const [connected, setConnected] = useState(false)
  const socket = useRef<WebSocket | null>(null)
  const handlers = useRef({ onMessage, onClosed })

  useEffect(() => {
    handlers.current = { onMessage, onClosed }
  })

  const send = useCallback((message: unknown) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message))
  }, [])

  useEffect(() => {
    let timer = 0
    let wait = 1000
    let stopped = false
    const open = () => {
      const ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${path}`)
      socket.current = ws
      ws.onopen = () => {
        wait = 1000
        setConnected(true)
      }
      ws.onmessage = (event) => {
        if (!stopped) handlers.current.onMessage(JSON.parse(String(event.data)) as Message, send)
      }
      ws.onclose = (event) => {
        if (stopped) return
        setConnected(false)
        handlers.current.onClosed(event.code)
        if (event.code === CHAT_BLOCKED) return
        // Spread out, so every viewer doesn't come back in the same instant after a restart.
        timer = window.setTimeout(open, wait * (0.75 + Math.random() / 2))
        wait = Math.min(wait * 2, 15000)
      }
    }
    open()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      socket.current?.close()
    }
  }, [path, send])

  return { connected, send }
}
