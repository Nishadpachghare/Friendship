import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Dices } from 'lucide-react'
import { useData } from '../../context/DataContext.jsx'
import { isLocalBlobUrl, resolveLocalBlobUrl } from '../../utils/cloudinary.js'
import { resolveApiMediaUrl } from '../../utils/api.js'

export default function MemoryMachine() {
  const { memories, timeline, markGameUnlocked } = useData()
  const [searching, setSearching] = useState(false)
  const [progress, setProgress] = useState(0)
  const [found, setFound] = useState(null)
  const [foundMediaSrc, setFoundMediaSrc] = useState('')
  const intervalRef = useRef(null)

  const pool = [...memories, ...timeline].filter(
    (m) => m && (m.caption || m.text) && !String(m.caption || m.text).toLowerCase().includes('oiykjn')
  )

  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [])

  useEffect(() => {
    if (!found) {
      setFoundMediaSrc('')
      return
    }
    let cancelled = false
    let objUrl = ''
    const raw = found.thumbnail || found.image || ''

    async function load() {
      if (!raw) {
        if (!cancelled) setFoundMediaSrc('')
        return
      }
      if (isLocalBlobUrl(raw)) {
        objUrl = await resolveLocalBlobUrl(raw)
        if (!cancelled) setFoundMediaSrc(objUrl)
      } else {
        if (!cancelled) setFoundMediaSrc(resolveApiMediaUrl(raw))
      }
    }

    load()
    return () => {
      cancelled = true
      if (objUrl) URL.revokeObjectURL(objUrl)
    }
  }, [found])

  function generate() {
    if (searching || pool.length === 0) return
    if (intervalRef.current) clearInterval(intervalRef.current)

    setFound(null)
    setSearching(true)
    setProgress(0)

    let current = 0
    intervalRef.current = setInterval(() => {
      current += 10 + Math.random() * 18
      if (current >= 100) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
        setProgress(100)
        const pick = pool[Math.floor(Math.random() * pool.length)]
        setFound(pick)
        setSearching(false)
        markGameUnlocked('memory-machine')
      } else {
        setProgress(current)
      }
    }, 120)
  }

  return (
    <div className="max-w-md mx-auto px-5 sm:px-8 py-20 text-center">
      <p className="text-xs tracking-[0.4em] text-ash mb-6">ONE BUTTON, ONE SURPRISE</p>
      <h1 className="font-display text-3xl text-parchment mb-10">Random Memory Machine</h1>

      <button
        type="button"
        onClick={generate}
        disabled={searching || pool.length === 0}
        className="mx-auto flex items-center gap-2 bg-gold hover:bg-gold-light disabled:opacity-60 text-ink font-medium rounded-full px-8 py-4 text-sm tracking-wide cursor-pointer"
      >
        <Dices size={18} /> GENERATE A MEMORY
      </button>

      {pool.length === 0 && (
        <p className="text-ash text-sm italic mt-6">
          No memories or timeline moments available yet.
        </p>
      )}

      <AnimatePresence mode="wait">
        {searching && (
          <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-10">
            <p className="text-ash text-sm mb-3">Searching our memories...</p>
            <div className="w-full h-1.5 bg-ink2 rounded-full overflow-hidden">
              <motion.div className="h-full bg-gold" animate={{ width: `${Math.min(progress, 100)}%` }} />
            </div>
          </motion.div>
        )}

        {found && !searching && (
          <motion.div
            key="found"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass rounded-2xl p-8 mt-10 shadow-goldglow relative group"
          >
            <p className="text-gold text-xs tracking-widest mb-3">FOUND ONE ❤️</p>
            {foundMediaSrc && (
              <div className="rounded-xl overflow-hidden mb-4 bg-ink2 max-h-56">
                <img
                  src={foundMediaSrc}
                  alt={found.caption || found.title || 'Memory'}
                  className="w-full h-full max-h-56 object-cover"
                />
              </div>
            )}
            {found.title && (
              <p className="font-display text-xl text-gold mb-1">{found.title}</p>
            )}
            <p className="text-ash text-xs mb-2">{found.date}</p>
            <p className="font-display italic text-xl text-parchment/90">"{found.caption || found.text}"</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
