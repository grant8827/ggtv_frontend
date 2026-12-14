import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Send, Users } from 'lucide-react'
import ChatMessages from './ChatMessages'
import { CHAT_BLOCKED, CHAT_FULL, useChatSocket, type ChatMessage } from './chat'

type Incoming =
  | { type: 'status'; open: boolean }
  | { type: 'joined'; person: { id: string; name: string }; messages: ChatMessage[] }
  | { type: 'message'; message: ChatMessage }
  | { type: 'deleted'; ids: string[] }
  | { type: 'notice'; text: string }
  | { type: 'sent' }

const NAME_KEY = 'ggtv-chat-name'
const PERSON_KEY = 'ggtv-chat-key'

function stored(key: string) {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private windows can refuse storage; the chat still works until the page is closed.
  }
}

// A random key that lets this phone come back as the same person after losing signal.
function readPersonKey() {
  const saved = stored(PERSON_KEY)
  if (saved) return saved
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  store(PERSON_KEY, key)
  return key
}

// The page viewers open from the QR code on screen: they type a name and join the live chat.
function ChatPage() {
  const [open, setOpen] = useState<boolean | null>(null)
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [name, setName] = useState(() => stored(NAME_KEY))
  const [personKey] = useState(readPersonKey)
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')
  const [ended, setEnded] = useState('')
  // The name to join with again after the connection drops or the chat reopens.
  const joinAs = useRef('')

  const { connected, send } = useChatSocket<Incoming>('/api/chat', (message, reply) => {
    if (message.type === 'status') {
      setOpen(message.open)
      if (!message.open) setPerson(null)
      else if (joinAs.current) reply({ type: 'join', name: joinAs.current, key: personKey })
    } else if (message.type === 'joined') {
      joinAs.current = message.person.name
      store(NAME_KEY, message.person.name)
      setPerson(message.person)
      setMessages(message.messages)
      setNotice('')
    } else if (message.type === 'message') {
      setMessages((list) => [...list, message.message].slice(-200))
    } else if (message.type === 'deleted') {
      setMessages((list) => list.filter((item) => !message.ids.includes(item.id)))
    } else if (message.type === 'sent') {
      setText('')
      setNotice('')
    } else if (message.type === 'notice') {
      setNotice(message.text)
    }
  }, (code) => {
    if (code === CHAT_BLOCKED) setEnded('The studio removed you from this chat.')
    else if (code === CHAT_FULL) setNotice('The chat is full right now. We’ll keep trying to get you in.')
  })

  useEffect(() => {
    document.title = 'GGTV | Live chat'
    return () => { document.title = 'GGTV | Live Broadcast' }
  }, [])

  function join(event: FormEvent) {
    event.preventDefault()
    setNotice('')
    send({ type: 'join', name, key: personKey })
  }

  function sendMessage(event: FormEvent) {
    event.preventDefault()
    if (text.trim()) send({ type: 'send', text })
  }

  return (
    <main className="chat-page">
      <header className="chat-header">
        <img className="brand-logo" src="/logo.png" alt="GGTV" />
        <h1>Live chat</h1>
        <Link to="/">Watch GGTV</Link>
      </header>

      {ended ? (
        <section className="chat-card"><h2>You left the chat</h2><p>{ended}</p></section>
      ) : open === null ? (
        <section className="chat-card"><p role="status">{notice || 'Connecting to the chat…'}</p></section>
      ) : !open ? (
        <section className="chat-card">
          <h2>The chat is closed</h2>
          <p>It opens during GGTV live shows. Keep this page open and you can join as soon as it starts.</p>
        </section>
      ) : !person && !connected ? (
        <section className="chat-card"><p role="status">Reconnecting to the chat…</p></section>
      ) : !person ? (
        <form className="chat-card" onSubmit={join}>
          <h2><Users size={18} /> Join the chat</h2>
          <label className="field-label">Your name
            <input className="text-input" value={name} onChange={(event) => setName(event.target.value)} maxLength={30} autoComplete="given-name" required autoFocus />
          </label>
          {notice && <p className="form-error" role="alert">{notice}</p>}
          <button className="button button-primary" type="submit">JOIN CHAT</button>
          <p className="chat-small">Everyone in the chat and the GGTV studio can see your name and messages, and they may be read on air. Please be kind, and don’t share phone numbers or other private details. <Link to="/privacy">Privacy</Link></p>
        </form>
      ) : (
        <>
          <ChatMessages messages={messages} ownId={person.id} empty="No messages yet. Say hello!" />
          <form className="chat-compose" onSubmit={sendMessage}>
            {(notice || !connected) && <p className="chat-notice" role="status">{connected ? notice : 'Connection lost. Reconnecting…'}</p>}
            <input className="text-input" value={text} onChange={(event) => setText(event.target.value)} maxLength={300} placeholder={`Message as ${person.name}`} aria-label="Your message" autoComplete="off" enterKeyHint="send" />
            <button className="button button-primary" type="submit" disabled={!connected || !text.trim()} aria-label="Send"><Send size={16} /></button>
          </form>
        </>
      )}
    </main>
  )
}

export default ChatPage
