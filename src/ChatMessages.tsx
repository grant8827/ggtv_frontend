import { useEffect, useRef, type ReactNode } from 'react'
import { formatTime } from './api'
import type { ChatMessage } from './chat'

// The list of messages, newest at the bottom. It follows new messages unless the reader has scrolled up.
function ChatMessages({ messages, ownId, empty, actions }: { messages: ChatMessage[]; ownId?: string; empty: string; actions?: (message: ChatMessage) => ReactNode }) {
  const list = useRef<HTMLOListElement>(null)
  const following = useRef(true)

  useEffect(() => {
    if (list.current && following.current) list.current.scrollTop = list.current.scrollHeight
  }, [messages])

  return (
    <ol
      className="chat-messages"
      ref={list}
      role="log"
      aria-label="Chat messages"
      tabIndex={0}
      onScroll={({ currentTarget: box }) => { following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60 }}
    >
      {messages.length === 0 && <li className="chat-empty">{empty}</li>}
      {messages.map((message) => (
        <li key={message.id} className={message.studio ? 'chat-message studio' : message.personId === ownId ? 'chat-message own' : 'chat-message'}>
          <div className="chat-message-head">
            <strong>{message.name}</strong>
            {message.studio && <span className="chat-studio-tag">STUDIO</span>}
            <time>{formatTime(message.at)}</time>
            {actions?.(message)}
          </div>
          <p>{message.text}</p>
        </li>
      ))}
    </ol>
  )
}

export default ChatMessages
