'use client'
import { useState } from 'react'

// Copies the full text (an address, or several joined by newlines); shows a tick for a moment.
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

export default function CopyBtn({ text, title = 'Copia indirizzo' }: { text: string; title?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" className={`icon-btn copy-btn${done ? ' done' : ''}`} title={done ? 'Copiato' : title}
      onClick={async (e) => {
        e.stopPropagation()
        e.preventDefault()
        await copyText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}>
      {done
        ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="M5 12l5 5L20 7" /></svg>
        : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>}
    </button>
  )
}
