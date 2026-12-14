import { useEffect, useState, type FormEvent } from 'react'
import { Ban, Send, Trash2 } from 'lucide-react'
import { api, errorMessage } from '../api'
import ChatMessages from '../ChatMessages'
import { useChatSocket, type ChatMessage, type ChatStatus } from '../chat'

type Incoming =
  | ({ type: 'welcome'; messages: ChatMessage[] } & ChatStatus)
  | ({ type: 'status' } & ChatStatus)
  | { type: 'message'; message: ChatMessage }
  | { type: 'deleted'; ids: string[] }
  | { type: 'cleared' }
  | { type: 'sent' }

// The studio's chat popup. It runs outside the switcher, so opening it never disturbs the broadcast.
function ChatWindow() {
  const [status, setStatus] = useState<ChatStatus | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const { connected, send } = useChatSocket<Incoming>('/api/studio/chat/socket', (message) => {
    if (message.type === 'welcome') {
      setStatus({ open: message.open, viewers: message.viewers })
      setMessages(message.messages)
    } else if (message.type === 'status') setStatus({ open: message.open, viewers: message.viewers })
    else if (message.type === 'message') setMessages((list) => [...list, message.message].slice(-200))
    else if (message.type === 'deleted') setMessages((list) => list.filter((item) => !message.ids.includes(item.id)))
    else if (message.type === 'cleared') setMessages([])
    else if (message.type === 'sent') setText('')
  }, () => {
    // If the studio sign-in has ended, this sends the window to the sign-in page.
    api('/studio/chat').catch(() => undefined)
  })

  useEffect(() => {
    document.title = 'GGTV Studio | Chat'
    return () => { document.title = 'GGTV | Live Broadcast' }
  }, [])

  async function toggle() {
    if (!status) return
    if (status.open && !window.confirm('Close the chat for everyone? The QR code comes off the screen too.')) return
    setBusy(true)
    setError('')
    try {
      setStatus(await api<ChatStatus>('/studio/chat', { method: 'PUT', body: { open: !status.open } }))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  function block(message: ChatMessage) {
    if (window.confirm(`Remove ${message.name} from this chat? All their messages are deleted too.`)) send({ type: 'block', personId: message.personId })
  }

  function reply(event: FormEvent) {
    event.preventDefault()
    if (text.trim()) send({ type: 'send', text })
  }

  return (
    <main className="chat-page studio-chat">
      <header className="chat-header">
        <h1>Chat</h1>
        <span className={status?.open ? 'chat-state open' : 'chat-state'}>{!connected ? 'CONNECTING…' : status?.open ? `OPEN · ${status.viewers} IN CHAT` : 'CLOSED'}</span>
        <button className={status?.open ? 'button button-danger' : 'button button-primary'} type="button" onClick={() => void toggle()} disabled={busy || !status || !connected}>
          {status?.open ? 'CLOSE CHAT' : 'OPEN CHAT'}
        </button>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}

      <ChatMessages
        messages={messages}
        empty={status?.open ? 'No messages yet. Viewers join by scanning the QR code on screen.' : 'The chat is closed. Open it here, or press TAKE CHAT in Go live to open it and show the QR code.'}
        actions={(message) => (
          <span className="chat-actions">
            <button type="button" onClick={() => send({ type: 'delete', id: message.id })} aria-label={`Delete message from ${message.name}`} title="Delete message"><Trash2 size={14} /></button>
            {message.personId && <button type="button" onClick={() => block(message)} aria-label={`Remove ${message.name} from the chat`} title="Remove this person"><Ban size={14} /></button>}
          </span>
        )}
      />

      <form className="chat-compose" onSubmit={reply}>
        <input className="text-input" value={text} onChange={(event) => setText(event.target.value)} maxLength={300} placeholder="Reply as GGTV" aria-label="Reply as GGTV" autoComplete="off" disabled={!status?.open} />
        <button className="button button-primary" type="submit" disabled={!connected || !status?.open || !text.trim()} aria-label="Send"><Send size={16} /></button>
      </form>
    </main>
  )
}

export default ChatWindow
