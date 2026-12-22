import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Download, Loader2, Compass, Calendar, MapPin, Sparkles, Check, BookOpen } from 'lucide-react'
import type { ArchiveModel, TravelStyle } from '../types'

type Props = {
  open: boolean
  onClose: () => void
  authFetch: (url: string, options?: RequestInit) => Promise<Response>
  initialTheme?: TravelStyle
}

export default function TravelArchiveModal({ open, onClose, authFetch, initialTheme = 'editorial' }: Props) {
  const [selectedTheme, setSelectedTheme] = useState<TravelStyle>(initialTheme)
  const [model, setModel] = useState<ArchiveModel | null>(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setSelectedTheme(initialTheme)
  }, [initialTheme, open])

  const loadArchivePreview = useCallback(
    async (theme: TravelStyle) => {
      setLoading(true)
      setError('')
      try {
        const res = await authFetch(`/api/archive/data?theme=${encodeURIComponent(theme)}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Could not build travel archive preview.')
        setModel(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load archive preview.')
      } finally {
        setLoading(false)
      }
    },
    [authFetch]
  )

  useEffect(() => {
    if (open) {
      loadArchivePreview(selectedTheme)
    }
  }, [open, selectedTheme, loadArchivePreview])

  async function handleDownloadPdf() {
    setDownloading(true)
    setError('')
    try {
      const res = await authFetch(`/api/archive/pdf?theme=${encodeURIComponent(selectedTheme)}`)
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || 'Failed to generate PDF archive.')
      }
      const blob = await res.blob()
      const disposition = res.headers.get('Content-Disposition') || ''
      const match = disposition.match(/filename="([^"]+)"/)
      const filename = match ? match[1] : `triptrail-travel-archive-${new Date().toISOString().split('T')[0]}.pdf`

      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1500)

      setDownloaded(true)
      setTimeout(() => setDownloaded(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download PDF archive.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 14 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-4xl max-h-[92vh] bg-[#FAF8F5] rounded-3xl shadow-2xl border border-[#DDD2C4] flex flex-col overflow-hidden"
          >
            {/* Top Bar */}
            <div className="px-4 sm:px-6 py-4 bg-white border-b border-[#EDE5DB] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FAF8F5] border border-[#EDE5DB] flex items-center justify-center text-[#E8654A]">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-[#A89682]">
                    Personalized Travel Journal
                  </p>
                  <h2 className="text-base sm:text-lg font-serif font-bold text-[#2B231D]">
                    Visual Travel Archive
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloading || loading || !model}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#E8654A] hover:bg-[#D75438] text-white text-xs font-semibold shadow-sm shadow-[#E8654A]/25 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {downloading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Rendering PDF…</span>
                    </>
                  ) : downloaded ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>PDF Saved</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[#F5F0EA] hover:bg-[#EDE5DB] text-[#6B5D4F] flex items-center justify-center cursor-pointer"
                  aria-label="Close archive preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Theme Switcher Strip */}
            {model?.availableThemes && (
              <div className="px-4 sm:px-6 py-2.5 bg-[#F5F0EA] border-b border-[#E5DBD0] flex items-center gap-2 overflow-x-auto no-scrollbar">
                <span className="text-[10px] font-mono uppercase text-[#8A7968] flex-shrink-0 mr-1">
                  Journal Theme:
                </span>
                {model.availableThemes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTheme(t.id)}
                    className={`flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      selectedTheme === t.id
                        ? 'bg-[#2B231D] text-white border-[#2B231D] shadow-2xs'
                        : 'bg-white text-[#5C4D3C] border-[#DDD2C4] hover:border-[#2B231D]/40'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/60"
                      style={{ background: t.accent }}
                    />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Scrollable Preview Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {error && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {error}
                </div>
              )}

              {loading && (
                <div className="py-16 flex flex-col items-center justify-center text-[#8A7968]">
                  <Loader2 className="w-7 h-7 animate-spin text-[#E8654A] mb-3" />
                  <p className="text-xs font-mono uppercase tracking-wider">Composing your editorial pages…</p>
                </div>
              )}

              {!loading && model && (
                <div className="space-y-6">
                  {/* Editorial Cover Page Preview */}
                  <div
                    className="relative rounded-2xl overflow-hidden border shadow-sm p-6 sm:p-10"
                    style={{
                      background: `linear-gradient(125deg, ${model.theme.coverBg} 0%, ${model.theme.coverBg} 52%, ${model.theme.coverPanel} 52%, ${model.theme.coverPanel} 100%)`,
                      borderColor: model.theme.border,
                    }}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <p
                        className="text-[10px] font-mono tracking-[0.25em] uppercase"
                        style={{ color: model.theme.ink }}
                      >
                        TripTrail · Personal Travel Archive
                      </p>
                      <div
                        className="w-10 h-10 rounded-full border flex items-center justify-center flex-shrink-0"
                        style={{ borderColor: model.theme.accent, color: model.theme.accent }}
                      >
                        <Compass className="w-5 h-5" />
                      </div>
                    </div>

                    <div className="mt-10 max-w-lg">
                      <div className="w-10 h-0.5 mb-3" style={{ background: model.theme.accent }} />
                      <p
                        className="text-[10px] font-mono uppercase tracking-widest"
                        style={{ color: model.theme.muted }}
                      >
                        {model.theme.label} Edition
                        {model.cover.yearSpan ? ` · ${model.cover.yearSpan}` : ''}
                      </p>
                      <h1
                        className="mt-2 text-3xl sm:text-5xl font-serif font-bold leading-tight"
                        style={{ color: model.theme.ink }}
                      >
                        {model.cover.title}
                      </h1>
                      <p
                        className="mt-3 text-sm sm:text-base font-serif italic"
                        style={{ color: model.theme.muted }}
                      >
                        {model.cover.subtitle}
                      </p>
                    </div>

                    <div
                      className="mt-8 p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      style={{ background: model.theme.card, borderColor: model.theme.border }}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className="w-11 h-11 rounded-full text-white font-serif font-bold text-lg flex items-center justify-center flex-shrink-0"
                          style={{ background: model.theme.ink }}
                        >
                          {model.user.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-[9px] font-mono uppercase tracking-wider" style={{ color: model.theme.accent }}>
                            Curated For
                          </p>
                          <p className="text-sm font-bold" style={{ color: model.theme.ink }}>
                            {model.user.name}
                          </p>
                          <p className="text-[11px]" style={{ color: model.theme.muted }}>
                            {model.cover.personalitySummary}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                      {[
                        { label: 'Completed Trips', val: model.stats.completedCount },
                        { label: 'Destinations', val: model.stats.uniqueDestinationCount },
                        { label: 'Days Traveled', val: model.stats.totalDaysTraveled },
                        {
                          label: 'Planned / Wishlist',
                          val: `${model.stats.plannedCount + model.stats.ongoingCount} / ${model.stats.wishlistCount}`,
                        },
                      ].map((s, i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-white/60 backdrop-blur-xs border border-white/60">
                          <p className="text-xl font-serif font-bold" style={{ color: model.theme.ink }}>
                            {s.val}
                          </p>
                          <p className="text-[9px] font-mono uppercase" style={{ color: model.theme.muted }}>
                            {s.label}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Completed Memories Collage Preview OR Empty-State Journal */}
                  {model.isEmptyArchive ? (
                    <div
                      className="rounded-2xl border border-dashed p-8 sm:p-12 text-center"
                      style={{ background: model.theme.paper, borderColor: model.theme.border }}
                    >
                      <div
                        className="w-12 h-12 mx-auto rounded-full flex items-center justify-center mb-3"
                        style={{ background: model.theme.accentSoft, color: model.theme.accent }}
                      >
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <h3 className="text-xl font-serif font-bold" style={{ color: model.theme.ink }}>
                        Your story is waiting for its first stamp.
                      </h3>
                      <p className="mt-2 text-xs sm:text-sm max-w-md mx-auto leading-relaxed font-serif italic" style={{ color: model.theme.muted }}>
                        TripTrail never fabricates memories, dates, or photographs. Your downloadable PDF includes an illustrated empty-state journal ready for your real adventures.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-[10px] font-mono uppercase tracking-widest" style={{ color: model.theme.accent }}>
                            Completed Memories · Visited
                          </p>
                          <h3 className="text-xl font-serif font-bold" style={{ color: model.theme.ink }}>
                            Scrapbook Spread Preview
                          </h3>
                        </div>
                        <span className="text-[10px] font-mono text-[#8A7968]">
                          {model.completedTrips.length} {model.completedTrips.length === 1 ? 'chapter' : 'chapters'}
                        </span>
                      </div>

                      <div className="space-y-5">
                        {model.completedTrips.map((entry) => {
                          const isRight = entry.layoutVariant === 'postcard-right' || entry.layoutVariant === 'editorial-split'
                          const tilt =
                            entry.layoutVariant === 'polaroid-left'
                              ? '-rotate-1'
                              : entry.layoutVariant === 'postcard-right'
                                ? 'rotate-1'
                                : 'rotate-0'
                          const initials = (entry.location || entry.title)
                            .split(/[\s,]+/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((w) => w[0].toUpperCase())
                            .join('')

                          return (
                            <div
                              key={entry.id || entry.index}
                              className={`rounded-2xl border p-4 sm:p-6 shadow-xs flex flex-col ${
                                isRight ? 'sm:flex-row-reverse' : 'sm:flex-row'
                              } gap-5 items-center`}
                              style={{ background: model.theme.card, borderColor: model.theme.border }}
                            >
                              {/* Polaroid visual frame */}
                              <div className={`relative w-full sm:w-48 flex-shrink-0 bg-white p-2 pb-7 rounded-md border border-[#E6DBD0] shadow-md transition-transform ${tilt}`}>
                                <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-12 h-3.5 bg-[#EFE6D8]/90 rotate-[-2deg] shadow-2xs" />
                                {entry.hasPhoto ? (
                                  <img
                                    src={entry.photo_data}
                                    alt={entry.title}
                                    className="w-full h-36 object-cover rounded-xs"
                                  />
                                ) : (
                                  <div
                                    className="w-full h-36 rounded-xs flex flex-col items-center justify-center relative overflow-hidden"
                                    style={{ background: entry.moodTint }}
                                  >
                                    <div
                                      className="absolute -right-4 -top-4 w-20 h-20 rounded-full opacity-25"
                                      style={{ background: entry.moodSwatch }}
                                    />
                                    <span className="text-3xl font-serif font-bold relative z-10" style={{ color: entry.moodDeep }}>
                                      {initials}
                                    </span>
                                    <span className="text-[9px] font-mono uppercase mt-1 relative z-10" style={{ color: entry.moodDeep }}>
                                      {entry.moodLabel} · № {String(entry.index).padStart(2, '0')}
                                    </span>
                                  </div>
                                )}
                                <p className="mt-2 text-center text-[10px] font-serif italic text-[#8A7968] truncate">
                                  {entry.monthYear || entry.location}
                                </p>
                              </div>

                              {/* Editorial text */}
                              <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span
                                    className="text-[10px] font-mono uppercase tracking-wider font-semibold"
                                    style={{ color: model.theme.accent }}
                                  >
                                    {entry.location}
                                  </span>
                                  <span
                                    className="px-2 py-0.5 rounded border border-dashed text-[9px] font-mono uppercase"
                                    style={{ borderColor: entry.moodDeep, color: entry.moodDeep }}
                                  >
                                    {entry.moodLabel} · № {String(entry.index).padStart(2, '0')}
                                  </span>
                                </div>
                                <h4 className="text-lg sm:text-xl font-serif font-bold" style={{ color: model.theme.ink }}>
                                  {entry.title}
                                </h4>
                                <p className="text-[11px] font-mono flex items-center gap-1.5" style={{ color: model.theme.muted }}>
                                  <Calendar className="w-3 h-3" />
                                  {entry.dateDisplay}
                                </p>
                                <p
                                  className="text-sm font-serif italic leading-relaxed"
                                  style={{ color: model.theme.ink }}
                                >
                                  {entry.note ? `“${entry.note}”` : 'No written reflection recorded for this trip.'}
                                </p>
                                {entry.highlights.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {entry.highlights.map((h, hi) => (
                                      <span
                                        key={hi}
                                        className="px-2 py-0.5 rounded-full text-[10px]"
                                        style={{ background: model.theme.accentSoft, color: model.theme.ink }}
                                      >
                                        • {h}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-[10px] font-mono pt-1" style={{ color: model.theme.muted }}>
                                  {entry.caption}
                                </p>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Separate Future Horizons Section (Upcoming + Wishlist) */}
                  {(model.ongoingTrips.length > 0 || model.plannedTrips.length > 0 || model.wishlistItems.length > 0) && (
                    <div
                      className="rounded-2xl border p-5 space-y-3"
                      style={{ background: model.theme.card, borderColor: model.theme.border }}
                    >
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-widest" style={{ color: model.theme.secondary }}>
                          Kept Separate · Not Yet Visited
                        </p>
                        <h3 className="text-lg font-serif font-bold" style={{ color: model.theme.ink }}>
                          Upcoming Trips & Wishlist
                        </h3>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {model.ongoingTrips.map((t) => (
                          <div key={`on-${t.id}`} className="p-3 rounded-xl border border-dashed border-[#A8C8E8] bg-[#F5FAFF]">
                            <span className="text-[9px] font-mono uppercase font-semibold text-[#2D7DD2]">In Progress</span>
                            <p className="text-xs font-bold text-[#2B231D] mt-0.5">{t.title}</p>
                            <p className="text-[10px] text-[#6B5D4F] flex items-center gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5" /> {t.location} · {t.dateDisplay}
                            </p>
                          </div>
                        ))}
                        {model.plannedTrips.map((t) => (
                          <div key={`pl-${t.id}`} className="p-3 rounded-xl border border-dashed border-[#E8C4B4] bg-[#FDF8F5]">
                            <span className="text-[9px] font-mono uppercase font-semibold text-[#E8654A]">Planned (Not Yet Visited)</span>
                            <p className="text-xs font-bold text-[#2B231D] mt-0.5">{t.title}</p>
                            <p className="text-[10px] text-[#6B5D4F] flex items-center gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5" /> {t.location} · {t.dateDisplay}
                            </p>
                          </div>
                        ))}
                        {model.wishlistItems.map((w) => (
                          <div key={`wl-${w.id}`} className="p-3 rounded-xl border border-dashed border-[#DDD2C4] bg-[#FAF8F5]">
                            <span className="text-[9px] font-mono uppercase font-semibold text-[#8A7968]">Wishlist · {w.season}</span>
                            <p className="text-xs font-bold text-[#2B231D] mt-0.5">{w.title}</p>
                            <p className="text-[10px] text-[#6B5D4F] flex items-center gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5" /> {w.location} · {w.vibe}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
