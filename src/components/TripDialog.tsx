import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, ArrowRight, MapPin, ImagePlus, Trash2 } from 'lucide-react'
import type { Trip } from '../types'

type Props = {
  open: boolean
  editingTrip?: Trip | null
  onClose: () => void
  onSave: (trip: Trip) => void
}

const MOODS: { id: Trip['mood']; label: string; icon: string; desc: string }[] = [
  { id: 'sunny', label: 'Sunny', icon: '☀️', desc: 'Warm, bright, carefree days' },
  { id: 'mist', label: 'Misty', icon: '☁️', desc: 'Foggy trails, tea gardens & rain' },
  { id: 'electric', label: 'Electric', icon: '⚡', desc: 'Neon city nights & street food' },
  { id: 'slow', label: 'Slow', icon: '🌿', desc: 'Quiet books, cafes & ocean tides' },
]

// Compress uploaded image to crisp JPEG data URL (PDFKit-compatible & compact)
function compressPhotoToJpeg(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const maxSide = 1200
        let { width, height } = img
        if (width > maxSide || height > maxSide) {
          if (width > height) {
            height = Math.round((height * maxSide) / width)
            width = maxSide
          } else {
            width = Math.round((width * maxSide) / height)
            height = maxSide
          }
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas not supported.'))
          return
        }
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.onerror = () => reject(new Error('Could not read the selected image.'))
      img.src = String(reader.result)
    }
    reader.onerror = () => reject(new Error('Could not read file.'))
    reader.readAsDataURL(file)
  })
}

export default function TripDialog({ open, editingTrip = null, onClose, onSave }: Props) {
  const [title, setTitle] = useState('')
  const [location, setLocation] = useState('')
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0])
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0])
  const [note, setNote] = useState('')
  const [highlights, setHighlights] = useState('')
  const [mood, setMood] = useState<Trip['mood']>('sunny')
  const [status, setStatus] = useState<'auto' | 'completed' | 'planned'>('auto')
  const [photoData, setPhotoData] = useState('')
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (open) {
      if (editingTrip) {
        setTitle(editingTrip.title || '')
        setLocation(editingTrip.location || '')
        setStartDate(String(editingTrip.start_date || '').split('T')[0])
        setEndDate(String(editingTrip.end_date || '').split('T')[0])
        setNote(editingTrip.note || '')
        setHighlights(editingTrip.highlights || '')
        setMood(editingTrip.mood || 'sunny')
        setStatus(editingTrip.status || 'auto')
        setPhotoData(editingTrip.photo_data || '')
      } else {
        setTitle('')
        setLocation('')
        setStartDate(new Date().toISOString().split('T')[0])
        setEndDate(new Date().toISOString().split('T')[0])
        setNote('')
        setHighlights('')
        setMood('sunny')
        setStatus('auto')
        setPhotoData('')
      }
      setError('')
    }
  }, [open, editingTrip])

  async function handlePhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPEG, PNG, or WebP).')
      return
    }
    try {
      setError('')
      const compressed = await compressPhotoToJpeg(file)
      setPhotoData(compressed)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process image.')
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || !location.trim() || !startDate || !endDate) {
      setError('Please provide title, location, and valid dates.')
      return
    }

    onSave({
      ...(editingTrip?.id ? { id: editingTrip.id } : {}),
      title: title.trim(),
      location: location.trim(),
      start_date: startDate,
      end_date: endDate,
      note: note.trim(),
      highlights: highlights.trim(),
      mood,
      status,
      photo_data: photoData,
    })

    setError('')
    onClose()
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#FAF8F5] rounded-3xl shadow-2xl border border-[#EDE5DB] my-4 z-10"
          >
            {/* Header */}
            <div className="p-6 pb-4 border-b border-[#EDE5DB] flex items-center justify-between sticky top-0 bg-[#FAF8F5] z-10">
              <div>
                <span className="text-[10px] font-mono tracking-widest text-[#A89682] uppercase">
                  {editingTrip ? 'EDIT JOURNAL ENTRY' : 'JOURNAL ENTRY'}
                </span>
                <h2 className="text-xl sm:text-2xl font-serif font-bold text-[#2B231D] mt-0.5">
                  {editingTrip ? 'Update your trip' : 'Capture your trip'}
                </h2>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[#EDE5DB]/70 hover:bg-[#EDE5DB] text-[#6B5D4F] flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 text-rose-600 text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">Trip Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Dawn over the backwaters"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] placeholder:text-[#B8A896] outline-none focus:border-[#E8654A] focus:ring-2 focus:ring-[#E8654A]/10 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">Where did you go?</label>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-[#E8654A] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="City, Region, or Country"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] placeholder:text-[#B8A896] outline-none focus:border-[#E8654A] focus:ring-2 focus:ring-[#E8654A]/10 transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] outline-none focus:border-[#E8654A] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">End Date</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] outline-none focus:border-[#E8654A] font-mono"
                  />
                </div>
              </div>

              {/* Trip Status (accurate archive separation) */}
              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">Trip Status</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'auto' as const, label: 'Auto (by date)' },
                    { id: 'completed' as const, label: 'Completed' },
                    { id: 'planned' as const, label: 'Planned' },
                  ].map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => setStatus(s.id)}
                      className={`py-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer ${
                        status === s.id
                          ? 'bg-[#2B231D] text-white border-[#2B231D]'
                          : 'bg-white text-[#6B5D4F] border-[#DDD2C4] hover:bg-[#F5F0EA]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Real Photo Upload */}
              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">
                  Memory Photograph (Optional — shown in your Travel Archive PDF)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoPick}
                  className="hidden"
                />
                {photoData ? (
                  <div className="relative rounded-2xl overflow-hidden border border-[#DDD2C4] bg-white">
                    <img src={photoData} alt="Trip preview" className="w-full h-40 object-cover" />
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoData('')
                        if (fileInputRef.current) fileInputRef.current.value = ''
                      }}
                      className="absolute top-2 right-2 p-2 rounded-full bg-black/55 hover:bg-black/75 text-white cursor-pointer"
                      aria-label="Remove photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-3 px-4 rounded-xl border border-dashed border-[#C4B5A3] bg-white/80 hover:bg-white text-xs text-[#6B5D4F] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4 text-[#E8654A]" />
                    <span>Upload a real photo from this trip</span>
                  </button>
                )}
              </div>

              {/* Mood / Vibe */}
              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-2">How did it feel? (Vibe)</label>
                <div className="grid grid-cols-2 gap-2">
                  {MOODS.map((m) => {
                    const isSelected = mood === m.id
                    return (
                      <button
                        type="button"
                        key={m.id}
                        onClick={() => setMood(m.id)}
                        className={`p-2.5 rounded-xl text-left border transition-all flex items-center gap-2.5 cursor-pointer ${
                          isSelected
                            ? 'border-[#2B231D] bg-white shadow-xs ring-1 ring-[#2B231D]'
                            : 'border-[#EDE5DB] bg-[#F5F0EA]/70 hover:bg-[#F5F0EA]'
                        }`}
                      >
                        <span className="text-xl">{m.icon}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#2B231D]">{m.label}</p>
                          <p className="text-[10px] text-[#8A7968] truncate">{m.desc}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Highlights */}
              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">
                  Highlights (Optional, comma-separated)
                </label>
                <input
                  type="text"
                  value={highlights}
                  onChange={(e) => setHighlights(e.target.value)}
                  placeholder="e.g. Abbey Falls, Estate coffee walk, Raja's Seat sunset"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] placeholder:text-[#B8A896] outline-none focus:border-[#E8654A]"
                />
              </div>

              {/* Reflection */}
              <div>
                <label className="block text-xs font-medium text-[#5C4D3C] mb-1.5">
                  What stayed with you? (Reflection)
                </label>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="The sound of waves at 6 AM, the scent of fresh cardamom, the quiet roadside temple..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-white text-xs text-[#2B231D] placeholder:text-[#B8A896] outline-none focus:border-[#E8654A] font-serif resize-none"
                />
              </div>

              <div className="pt-2">
                <motion.button
                  whileHover={{ scale: 1.01, y: -1 }}
                  whileTap={{ scale: 0.98, y: 0 }}
                  transition={{ duration: 0.18 }}
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-[#E8654A] hover:bg-[#D75438] text-white text-xs font-semibold shadow-md shadow-[#E8654A]/25 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{editingTrip ? 'Save changes' : 'Save this journey'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
