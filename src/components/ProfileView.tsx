import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Download,
  Smartphone,
  Check,
  LogOut,
  Loader2,
  ShieldCheck,
  BookOpen,
  FileJson,
  Sparkles,
  Database,
} from 'lucide-react'
import TravelArchiveModal from './TravelArchiveModal'
import type { User as UserType, Trip, WishlistItem, TravelStyle, VehicleType } from '../types'

type Props = {
  user: UserType | null
  trips: Trip[]
  wishlist: WishlistItem[]
  authFetch: (url: string, options?: RequestInit) => Promise<Response>
  onLogout: () => void
  onUpdateProfile: (payload: {
    name: string
    travel_style?: TravelStyle
    home_base?: string
    bio?: string
    preferred_vehicle?: VehicleType
    currentPassword?: string
    newPassword?: string
  }) => Promise<void>
}

const TRAVEL_STYLES: { id: TravelStyle; label: string; desc: string; swatch: string }[] = [
  { id: 'editorial', label: 'Editorial Sand', desc: 'Warm linen & coral stamps', swatch: '#E8654A' },
  { id: 'wanderer', label: 'Sunlit Postcard', desc: 'Terracotta & postcard frames', swatch: '#C95A2E' },
  { id: 'minimalist', label: 'Gallery Monograph', desc: 'Porcelain & crisp slate', swatch: '#2B4C6F' },
  { id: 'adventurer', label: 'Field Notebook', desc: 'Forest & amber notes', swatch: '#2E5E4E' },
  { id: 'slow', label: 'Botanical Diary', desc: 'Soft sage & calm pacing', swatch: '#4F7A5D' },
]

export default function ProfileView({
  user,
  trips,
  wishlist,
  authFetch,
  onLogout,
  onUpdateProfile,
}: Props) {
  const [downloadedJson, setDownloadedJson] = useState(false)
  const [archiveModalOpen, setArchiveModalOpen] = useState(false)
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const [downloadedPdf, setDownloadedPdf] = useState(false)
  const [archiveError, setArchiveError] = useState('')

  // Profile & travel personality state
  const [name, setName] = useState(user?.name || '')
  const [homeBase, setHomeBase] = useState(user?.home_base || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [travelStyle, setTravelStyle] = useState<TravelStyle>(user?.travel_style || 'editorial')
  const [preferredVehicle, setPreferredVehicle] = useState<VehicleType>(user?.preferred_vehicle || 'car')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (user) {
      setName(user.name || '')
      setHomeBase(user.home_base || '')
      setBio(user.bio || '')
      setTravelStyle(user.travel_style || 'editorial')
      setPreferredVehicle(user.preferred_vehicle || 'car')
    }
  }, [user])

  const todayIso = new Date().toISOString().split('T')[0]
  const completedCount = trips.filter((t) => {
    if (t.status === 'completed') return true
    if (t.status === 'planned') return false
    const start = String(t.start_date || '').split('T')[0]
    const end = String(t.end_date || '').split('T')[0]
    return start <= todayIso && end <= todayIso
  }).length

  async function downloadPdfArchive() {
    setDownloadingPdf(true)
    setArchiveError('')
    try {
      const res = await authFetch(`/api/archive/pdf?theme=${encodeURIComponent(travelStyle)}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Could not generate PDF archive.')
      }
      const blob = await res.blob()
      const disposition = res.headers.get('Content-Disposition') || ''
      const match = disposition.match(/filename="([^"]+)"/)
      const filename = match ? match[1] : `triptrail-archive-${new Date().toISOString().split('T')[0]}.pdf`

      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1500)

      setDownloadedPdf(true)
      setTimeout(() => setDownloadedPdf(false), 3000)
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'PDF download failed.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  function exportTripsJSON() {
    const backupData = {
      user: {
        name: user?.name,
        email: user?.email,
        home_base: user?.home_base || '',
        travel_style: user?.travel_style || 'editorial',
      },
      exported_at: new Date().toISOString(),
      trips,
      wishlist,
    }
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backupData, null, 2))
    const downloadAnchor = document.createElement('a')
    downloadAnchor.setAttribute('href', dataStr)
    downloadAnchor.setAttribute('download', `triptrail-backup-${new Date().toISOString().split('T')[0]}.json`)
    document.body.appendChild(downloadAnchor)
    downloadAnchor.click()
    downloadAnchor.remove()
    setDownloadedJson(true)
    setTimeout(() => setDownloadedJson(false), 2500)
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault()
    setProfileMsg(null)
    setSaving(true)

    try {
      await onUpdateProfile({
        name,
        travel_style: travelStyle,
        home_base: homeBase,
        bio,
        preferred_vehicle: preferredVehicle,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      })
      setProfileMsg({ type: 'success', text: 'Profile and travel personality saved.' })
      setCurrentPassword('')
      setNewPassword('')
    } catch (err) {
      setProfileMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="px-4 sm:px-6 py-6 pb-28 max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <span className="text-[10px] font-mono tracking-widest text-[#A89682] uppercase">
          ACCOUNT & PERSONAL ARCHIVE
        </span>
        <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[#2B231D] mt-1">
          Traveler Profile
        </h1>
      </div>

      {/* User Card */}
      {user && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-6 rounded-3xl bg-white border border-[#EDE5DB] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#2B231D] text-white text-xl font-bold flex items-center justify-center shadow-xs">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#2B231D]">{user.name}</h2>
              <p className="text-xs text-[#8A7968] font-mono">{user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-[#EDE5DB] text-[10px] font-mono text-[#6B5D4F]">
                  {completedCount} Completed
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-[#EDE5DB] text-[10px] font-mono text-[#6B5D4F]">
                  {trips.length} Total {trips.length === 1 ? 'Trip' : 'Trips'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[#FAF8F5] border border-[#EDE5DB] text-[10px] font-mono text-[#6B5D4F]">
                  {wishlist.length} Wishlist
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              if (window.confirm('Are you sure you want to sign out?')) {
                onLogout()
              }
            }}
            className="self-start sm:self-center inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </motion.div>
      )}

      {/* Primary Visual Travel Archive Card (PDF Journal) */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.06 }}
        className="p-6 rounded-3xl bg-gradient-to-br from-[#EFE5DA] via-[#F7EFE6] to-[#FFFFFF] border border-[#DFD2C3] shadow-sm space-y-4"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono tracking-widest uppercase text-[#E8654A] font-semibold">
              <Sparkles className="w-3 h-3" />
              Editorial PDF Journal
            </span>
            <h3 className="mt-1 text-xl font-serif font-bold text-[#2B231D]">
              Export Your Travel Archive
            </h3>
            <p className="mt-1 text-xs text-[#6B5D4F] leading-relaxed max-w-md">
              Generate a personalized, collage-style PDF travel journal featuring your cover page, completed journey memories, real photos, and separate upcoming & wishlist pages.
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#2B231D] text-white flex items-center justify-center flex-shrink-0 shadow-xs">
            <BookOpen className="w-5 h-5 text-[#E8654A]" />
          </div>
        </div>

        {archiveError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {archiveError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setArchiveModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#E8654A] hover:bg-[#D75438] text-white text-xs font-semibold shadow-sm shadow-[#E8654A]/25 transition-colors cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Preview & Customize Archive</span>
          </button>

          <button
            type="button"
            onClick={downloadPdfArchive}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF8F5] border border-[#DDD2C4] text-[#2B231D] text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {downloadingPdf ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8654A]" />
                <span>Generating PDF…</span>
              </>
            ) : downloadedPdf ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>PDF Downloaded</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-[#E8654A]" />
                <span>Download PDF</span>
              </>
            )}
          </button>
        </div>
      </motion.div>

      {/* Profile, Travel Personality & Password Update Form */}
      <motion.form
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        onSubmit={handleSaveProfile}
        className="p-6 rounded-3xl bg-white border border-[#EDE5DB] shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#E8654A]" />
          <h3 className="text-sm font-semibold text-[#2B231D]">Travel Personality & Account Settings</h3>
        </div>

        <AnimatePresence>
          {profileMsg && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className={`p-3 rounded-xl text-xs leading-relaxed ${
                profileMsg.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-600 border border-rose-200'
              }`}
            >
              {profileMsg.text}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#5C4D3C] mb-1">Display Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs outline-none focus:border-[#E8654A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C4D3C] mb-1">Home Base (Optional)</label>
            <input
              type="text"
              value={homeBase}
              onChange={(e) => setHomeBase(e.target.value)}
              placeholder="e.g. Bengaluru, India"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs outline-none focus:border-[#E8654A]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#5C4D3C] mb-1">
            Short Travel Bio / Archive Cover Note (Optional)
          </label>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="e.g. Chasing quiet coastal roads, misty coffee estates, and slow mornings."
            className="w-full px-3.5 py-2 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs font-serif outline-none focus:border-[#E8654A] resize-none"
          />
        </div>

        {/* Visual Archive Style Preference */}
        <div>
          <label className="block text-xs font-medium text-[#5C4D3C] mb-2">
            Archive Visual Style
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {TRAVEL_STYLES.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => setTravelStyle(s.id)}
                className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                  travelStyle === s.id
                    ? 'border-[#2B231D] bg-[#FAF8F5] ring-1 ring-[#2B231D]'
                    : 'border-[#EDE5DB] bg-white hover:bg-[#FAF8F5]'
                }`}
              >
                <span className="w-4 h-4 rounded-full flex-shrink-0" style={{ background: s.swatch }} />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#2B231D]">{s.label}</p>
                  <p className="text-[10px] text-[#8A7968] truncate">{s.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Default Vehicle for AI Route Curator */}
        <div>
          <label className="block text-xs font-medium text-[#5C4D3C] mb-1">
            Default Vehicle (for AI Route Curator)
          </label>
          <select
            value={preferredVehicle}
            onChange={(e) => setPreferredVehicle(e.target.value as VehicleType)}
            className="w-full sm:w-64 px-3.5 py-2 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs outline-none focus:border-[#E8654A]"
          >
            <option value="car">Car (Petrol / Diesel)</option>
            <option value="ev">Electric Vehicle (EV)</option>
            <option value="hybrid">Hybrid</option>
            <option value="bike">Motorcycle</option>
          </select>
        </div>

        <div className="pt-2 border-t border-[#F5F0EA]">
          <p className="text-[11px] font-mono text-[#A89682] uppercase mb-2">Change Password (Optional)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8A7968] mb-1">Current Password</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full px-3.5 py-2 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs outline-none focus:border-[#E8654A]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8A7968] mb-1">New Password (Min 6 chars)</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password"
                className="w-full px-3.5 py-2 rounded-xl border border-[#DDD2C4] bg-[#FAF8F5] text-xs outline-none focus:border-[#E8654A]"
              />
            </div>
          </div>
        </div>

        <motion.button
          whileHover={{ scale: 1.01, y: -0.5 }}
          whileTap={{ scale: 0.98, y: 0 }}
          transition={{ duration: 0.15 }}
          type="submit"
          disabled={saving}
          className="py-2.5 px-5 rounded-xl bg-[#2B231D] text-white text-xs font-semibold hover:bg-black transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-2xs"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Save Preferences</span>}
        </motion.button>
      </motion.form>

      {/* Secondary Raw Data Backup (Optional JSON Export) */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="p-5 rounded-3xl bg-white border border-[#EDE5DB] shadow-xs flex items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FAF8F5] border border-[#EDE5DB] flex items-center justify-center text-[#8A7968] flex-shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-[#2B231D]">Raw Data Backup (Optional)</h3>
            <p className="text-[11px] text-[#8A7968] mt-0.5">
              Download your account data as a developer-friendly JSON file for personal backup.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={exportTripsJSON}
          className="py-2 px-3.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F5F0EA] border border-[#EDE5DB] text-[11px] font-semibold text-[#5C4D3C] flex items-center gap-1.5 transition-colors flex-shrink-0 cursor-pointer"
        >
          {downloadedJson ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>Saved</span>
            </>
          ) : (
            <>
              <FileJson className="w-3.5 h-3.5 text-[#8A7968]" />
              <span>JSON Backup</span>
            </>
          )}
        </button>
      </motion.div>

      {/* Standalone Installation Card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="p-5 rounded-3xl bg-gradient-to-br from-[#EFE5DA] to-[#FAF8F5] border border-[#DDD2C4] shadow-xs flex items-start gap-4"
      >
        <div className="w-10 h-10 rounded-2xl bg-[#E8654A] text-white flex items-center justify-center flex-shrink-0 shadow-sm">
          <Smartphone className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[#2B231D]">Install as Native App (PWA)</h3>
          <p className="mt-1 text-xs text-[#6B5D4F] leading-relaxed">
            TripTrail supports standalone PWA mode. Tap your browser's <strong>"Share" → "Add to Home Screen"</strong> on mobile devices for full-screen offline experience.
          </p>
        </div>
      </motion.div>

      {/* Interactive Archive Preview & PDF Download Modal */}
      <TravelArchiveModal
        open={archiveModalOpen}
        onClose={() => setArchiveModalOpen(false)}
        authFetch={authFetch}
        initialTheme={travelStyle}
      />
    </div>
  )
}
