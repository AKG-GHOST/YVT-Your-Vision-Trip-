import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Sparkles,
  Send,
  ExternalLink,
  Loader2,
  Navigation,
  MapPin,
  SlidersHorizontal,
  Bookmark,
  BookmarkCheck,
  Trash2,
  Clock,
  Route,
  Zap,
  Fuel,
  Hotel,
  Utensils,
  Trees,
  Coffee,
  Star,
  Info,
  X,
  RefreshCw,
} from 'lucide-react'
import RouteMapView, { CATEGORY_STYLE, matchesMapFilter } from './RouteMapView'
import type { RouteResult, RouteWaypoint, SavedRoute, VehicleType } from '../types'

type Props = {
  authFetch: (url: string, options?: RequestInit) => Promise<Response>
  defaultVehicle?: VehicleType
}

const PRESET_ROUTES = [
  'Travel from Bengaluru to Coorg, include scenic coffee plantations, EV charging stations, affordable hotels and good places to eat',
  'Goa to Gokarna with beach stops and good cafes',
  'Mumbai to Lonavala then Mahabaleshwar, scenic viewpoints and rest stops',
  'Jaipur to Udaipur via Jodhpur, heritage forts and budget hotels',
]

const MAP_FILTERS = [
  { id: 'all', label: 'All Stops' },
  { id: 'route', label: 'Route' },
  { id: 'energy', label: 'EV / Fuel' },
  { id: 'stays', label: 'Stays' },
  { id: 'food', label: 'Food & Cafes' },
  { id: 'scenic', label: 'Scenic' },
]

export default function RoutePlannerCard({ authFetch, defaultVehicle = 'car' }: Props) {
  const [prompt, setPrompt] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<RouteResult | null>(null)
  const [error, setError] = useState('')

  // Map interaction state
  const [activeFilter, setActiveFilter] = useState('all')
  const [selectedPlace, setSelectedPlace] = useState<RouteWaypoint | null>(null)
  const [highlightedLeg, setHighlightedLeg] = useState<number | null>(null)

  // Preferences editor for modify & regenerate
  const [showPrefs, setShowPrefs] = useState(false)
  const [prefOrigin, setPrefOrigin] = useState('')
  const [prefDest, setPrefDest] = useState('')
  const [prefVia, setPrefVia] = useState('')
  const [prefVehicle, setPrefVehicle] = useState<VehicleType>(defaultVehicle)
  const [prefCharging, setPrefCharging] = useState(false)
  const [prefFuel, setPrefFuel] = useState(false)
  const [prefHotels, setPrefHotels] = useState(false)
  const [prefHotelTier, setPrefHotelTier] = useState<'affordable' | 'balanced' | 'boutique' | 'luxury'>('affordable')
  const [prefFood, setPrefFood] = useState(false)
  const [prefRestStops, setPrefRestStops] = useState(false)
  const [prefScenic, setPrefScenic] = useState(true)
  const [prefAvoidTolls, setPrefAvoidTolls] = useState(false)
  const [prefAvoidHighways, setPrefAvoidHighways] = useState(false)
  const [prefDeparture, setPrefDeparture] = useState('07:30')

  // Saved routes state (user-isolated)
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([])
  const [showSavedDrawer, setShowSavedDrawer] = useState(false)
  const [savingRoute, setSavingRoute] = useState(false)
  const [routeSavedOk, setRouteSavedOk] = useState(false)

  const loadSavedRoutes = useCallback(async () => {
    try {
      const res = await authFetch('/api/routes')
      if (!res.ok) return
      const data = await res.json()
      if (Array.isArray(data)) setSavedRoutes(data)
    } catch {
      // silent
    }
  }, [authFetch])

  useEffect(() => {
    loadSavedRoutes()
  }, [loadSavedRoutes])

  function syncPrefsFromResult(data: RouteResult) {
    const intent = data.intent
    setPrefOrigin(intent.origin || '')
    setPrefDest(intent.destination || '')
    setPrefVia((intent.intermediateDestinations || []).join(', '))
    setPrefVehicle(intent.vehicleType || defaultVehicle)
    setPrefCharging(Boolean(intent.needsCharging))
    setPrefFuel(Boolean(intent.needsFuel))
    setPrefHotels(Boolean(intent.needsHotels))
    setPrefHotelTier(intent.hotelPreference || 'balanced')
    setPrefFood(Boolean(intent.needsFood))
    setPrefRestStops(Boolean(intent.needsRestStops))
    setPrefScenic(Boolean(intent.scenicRoute))
    setPrefAvoidTolls(Boolean(intent.avoidTolls))
    setPrefAvoidHighways(Boolean(intent.avoidHighways))
    setPrefDeparture(intent.departureTime || '07:30')
  }

  async function planRoute(targetPrompt?: string, preferences?: Record<string, unknown>) {
    const textToPlan = (targetPrompt !== undefined ? targetPrompt : prompt).trim()
    if (!textToPlan && !preferences?.origin) {
      setError('Enter an itinerary like "Bengaluru to Coorg, include coffee plantations and EV charging."')
      return
    }

    setLoading(true)
    setError('')
    setSelectedPlace(null)
    setHighlightedLeg(null)
    setRouteSavedOk(false)
    if (targetPrompt !== undefined) setPrompt(targetPrompt)

    try {
      const res = await authFetch('/api/ai/route', {
        method: 'POST',
        body: JSON.stringify({
          prompt: textToPlan,
          preferences: preferences || {},
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to plan route.')
      setResult(data)
      setActiveFilter('all')
      syncPrefsFromResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate route. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function handleRegenerateWithPrefs() {
    const viaList = prefVia
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    planRoute(prompt || `${prefOrigin} to ${prefDest}`, {
      origin: prefOrigin.trim(),
      destination: prefDest.trim(),
      intermediateDestinations: viaList,
      vehicleType: prefVehicle,
      needsCharging: prefCharging,
      needsFuel: prefFuel,
      needsHotels: prefHotels,
      hotelPreference: prefHotelTier,
      needsFood: prefFood,
      needsRestStops: prefRestStops,
      scenicRoute: prefScenic,
      avoidTolls: prefAvoidTolls,
      avoidHighways: prefAvoidHighways,
      departureTime: prefDeparture,
    })
    setShowPrefs(false)
  }

  async function handleSaveRoute() {
    if (!result || savingRoute) return
    setSavingRoute(true)
    try {
      const res = await authFetch('/api/routes', {
        method: 'POST',
        body: JSON.stringify({
          title: `${result.waypoints[0]?.name} → ${result.waypoints[result.waypoints.length - 1]?.name}`,
          prompt: prompt || result.summary,
          route: result,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not save route.')
      setSavedRoutes((prev) => [data, ...prev])
      setRouteSavedOk(true)
      setTimeout(() => setRouteSavedOk(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save route.')
    } finally {
      setSavingRoute(false)
    }
  }

  async function handleDeleteSavedRoute(id: number) {
    try {
      const res = await authFetch(`/api/routes/${id}`, { method: 'DELETE' })
      if (!res.ok) return
      setSavedRoutes((prev) => prev.filter((r) => r.id !== id))
    } catch {
      // silent
    }
  }

  function handleLoadSavedRoute(sr: SavedRoute) {
    if (!sr.route?.waypoints?.length) return
    setPrompt(sr.prompt || '')
    setResult(sr.route)
    setSelectedPlace(null)
    setHighlightedLeg(null)
    setActiveFilter('all')
    syncPrefsFromResult(sr.route)
    setShowSavedDrawer(false)
  }

  const handleSelectPlace = useCallback((place: RouteWaypoint) => {
    setSelectedPlace(place)
    if (place.order && place.order >= 2) {
      setHighlightedLeg(place.order - 2)
    } else {
      setHighlightedLeg(null)
    }
  }, [])

  const recommendedFiltered = (result?.recommendedPlaces || []).filter((p) => {
    if (activeFilter === 'route') return false
    return matchesMapFilter(p, activeFilter)
  })

  const activeCategoryWaypointCount = (result?.waypoints || []).filter(
    (w) => matchesMapFilter(w, activeFilter) && w.category !== 'origin' && w.category !== 'destination'
  ).length

  return (
    <motion.section
      id="route-planner"
      initial={{ opacity: 0, y: 15 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-20px' }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-4 sm:mx-6 mt-6 rounded-2xl border border-[#DCE8EF] bg-gradient-to-b from-[#F2F8FC] to-[#FFFFFF] p-4 sm:p-6 shadow-xs overflow-hidden"
    >
      {/* Subtle top accent sweep */}
      <div className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none overflow-hidden opacity-75">
        <div
          className="w-1/2 h-full bg-gradient-to-r from-transparent via-[#2D7DD2]/50 to-transparent"
          style={{ animation: 'light-sweep 9s ease-in-out infinite' }}
        />
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-md bg-[#2D7DD2]/10 text-[#2D7DD2] inline-flex items-center justify-center">
              <Navigation className="w-3.5 h-3.5" />
            </span>
            <p className="text-[10px] font-mono tracking-[1.4px] text-[#648499] uppercase">
              AI Route Curator
            </p>
          </div>
          <h2 className="mt-1.5 text-lg sm:text-xl font-bold tracking-tight text-[#233544]">
            Map your next voyage.
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {savedRoutes.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSavedDrawer(!showSavedDrawer)}
              className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-[#E8F1F6] px-2.5 py-1 text-[10px] font-mono text-[#3E5B6E] border border-[#CFDFEB] transition-colors cursor-pointer"
            >
              <Bookmark className="w-3 h-3 text-[#2D7DD2]" />
              <span>SAVED ({savedRoutes.length})</span>
            </button>
          )}
          <span className="flex items-center gap-1 rounded-full bg-[#E8F5D8] px-2.5 py-1 text-[10px] font-mono text-[#4D7E26] font-medium border border-[#D5EAC1]">
            <Sparkles className="w-3 h-3 text-[#E8654A]" />
            <span>LIVE MAP</span>
          </span>
        </div>
      </div>

      <p className="mt-1.5 text-xs text-[#708999] leading-relaxed">
        Describe your starting point, destination, vehicle, scenic interests, stays, charging/fuel, or dining stops. TripTrail plots the full interactive route right here.
      </p>

      {/* Saved Routes Drawer */}
      <AnimatePresence>
        {showSavedDrawer && savedRoutes.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-3 p-3 rounded-xl bg-white border border-[#CFDFEB] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase text-[#648499]">Your Saved Routes</span>
                <button
                  type="button"
                  onClick={() => setShowSavedDrawer(false)}
                  className="text-[#829CAE] hover:text-[#233544] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {savedRoutes.map((sr) => (
                  <div
                    key={sr.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#F5F9FC] hover:bg-[#EAF2F8] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSavedRoute(sr)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-[#233544] truncate">{sr.title}</p>
                      <p className="text-[10px] text-[#708999] font-mono">
                        {sr.distance} · {sr.duration}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedRoute(sr.id)}
                      className="p-1.5 text-[#A0B5C2] hover:text-rose-500 cursor-pointer"
                      aria-label="Delete saved route"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Preset prompt pills */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {PRESET_ROUTES.map((preset, i) => (
          <button
            key={i}
            type="button"
            onClick={() => planRoute(preset)}
            disabled={loading}
            className={`text-[10px] font-sans px-2.5 py-1 rounded-full text-left transition-all cursor-pointer disabled:opacity-50 ${
              prompt === preset
                ? 'bg-[#2D7DD2] text-white shadow-2xs font-medium'
                : 'bg-[#E5EEF4] text-[#416277] hover:bg-[#D5E5F0]'
            }`}
          >
            {preset.length > 52 ? preset.slice(0, 52) + '…' : preset}
          </button>
        ))}
      </div>

      {/* Natural-language prompt input */}
      <div className="mt-3.5 flex flex-col sm:flex-row gap-2">
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              planRoute()
            }
          }}
          placeholder="e.g. Travel from Bengaluru to Coorg, include scenic coffee plantations, EV charging stations, affordable hotels and good places to eat."
          className="flex-1 min-w-0 px-3.5 py-2.5 text-xs rounded-xl border border-[#CFDFEB] bg-white text-[#233544] placeholder:text-[#9FB7C6] outline-none focus:border-[#2D7DD2] focus:ring-2 focus:ring-[#2D7DD2]/10 transition-all shadow-2xs resize-none"
        />
        <div className="flex sm:flex-col gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => planRoute()}
            disabled={loading}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#2D7DD2] hover:bg-[#1A5FA8] text-white text-xs font-semibold transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 shadow-sm cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>Plan Route</span>
                <Send className="w-3.5 h-3.5" />
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowPrefs(!showPrefs)}
            className={`px-3 py-2 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
              showPrefs
                ? 'bg-[#2B231D] text-white border-[#2B231D]'
                : 'bg-white text-[#416277] border-[#CFDFEB] hover:bg-[#E8F1F6]'
            }`}
            title="Customize route preferences"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Refine</span>
          </button>
        </div>
      </div>

      {/* Expandable Preferences Editor */}
      <AnimatePresence>
        {showPrefs && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-3 p-4 rounded-xl bg-white border border-[#CFDFEB] space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">Start</label>
                  <input
                    value={prefOrigin}
                    onChange={(e) => setPrefOrigin(e.target.value)}
                    placeholder="e.g. Bengaluru"
                    className="w-full px-3 py-2 rounded-lg border border-[#CFDFEB] text-xs outline-none focus:border-[#2D7DD2]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">Destination</label>
                  <input
                    value={prefDest}
                    onChange={(e) => setPrefDest(e.target.value)}
                    placeholder="e.g. Coorg"
                    className="w-full px-3 py-2 rounded-lg border border-[#CFDFEB] text-xs outline-none focus:border-[#2D7DD2]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">
                    Via / Intermediate Towns (comma-separated)
                  </label>
                  <input
                    value={prefVia}
                    onChange={(e) => setPrefVia(e.target.value)}
                    placeholder="e.g. Mysuru, Kushalnagar"
                    className="w-full px-3 py-2 rounded-lg border border-[#CFDFEB] text-xs outline-none focus:border-[#2D7DD2]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">Departure</label>
                  <input
                    type="time"
                    value={prefDeparture}
                    onChange={(e) => setPrefDeparture(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CFDFEB] text-xs font-mono outline-none focus:border-[#2D7DD2]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">Vehicle</label>
                  <select
                    value={prefVehicle}
                    onChange={(e) => {
                      const v = e.target.value as VehicleType
                      setPrefVehicle(v)
                      if (v === 'ev') {
                        setPrefCharging(true)
                        setPrefFuel(false)
                      }
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#CFDFEB] text-xs bg-white outline-none focus:border-[#2D7DD2]"
                  >
                    <option value="car">Car (Petrol/Diesel)</option>
                    <option value="ev">Electric Vehicle (EV)</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="bike">Motorcycle</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-[#648499] uppercase mb-1">Hotel Tier</label>
                  <select
                    value={prefHotelTier}
                    onChange={(e) => setPrefHotelTier(e.target.value as typeof prefHotelTier)}
                    disabled={!prefHotels}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#CFDFEB] text-xs bg-white outline-none focus:border-[#2D7DD2] disabled:opacity-50"
                  >
                    <option value="affordable">Affordable / Budget</option>
                    <option value="balanced">Mid-range</option>
                    <option value="boutique">Homestay / Boutique</option>
                    <option value="luxury">Resort / Luxury</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { active: prefCharging, toggle: () => setPrefCharging(!prefCharging), label: 'EV Charging', icon: Zap },
                  { active: prefFuel, toggle: () => setPrefFuel(!prefFuel), label: 'Fuel Stations', icon: Fuel },
                  { active: prefHotels, toggle: () => setPrefHotels(!prefHotels), label: 'Hotels / Stays', icon: Hotel },
                  { active: prefFood, toggle: () => setPrefFood(!prefFood), label: 'Food & Cafes', icon: Utensils },
                  { active: prefScenic, toggle: () => setPrefScenic(!prefScenic), label: 'Scenic Spots', icon: Trees },
                  { active: prefRestStops, toggle: () => setPrefRestStops(!prefRestStops), label: 'Rest Stops', icon: Coffee },
                  { active: prefAvoidTolls, toggle: () => setPrefAvoidTolls(!prefAvoidTolls), label: 'Avoid Tolls', icon: Route },
                  { active: prefAvoidHighways, toggle: () => setPrefAvoidHighways(!prefAvoidHighways), label: 'Avoid Highways', icon: Route },
                ].map((opt, idx) => {
                  const Icon = opt.icon
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={opt.toggle}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                        opt.active
                          ? 'bg-[#2D7DD2] text-white border-[#2D7DD2]'
                          : 'bg-[#F5F9FC] text-[#526D80] border-[#D4E2EC] hover:bg-[#E7F0F7]'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{opt.label}</span>
                    </button>
                  )
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E6F0F6]">
                <button
                  type="button"
                  onClick={() => setShowPrefs(false)}
                  className="px-3 py-1.5 rounded-lg text-[11px] text-[#648499] hover:text-[#233544] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRegenerateWithPrefs}
                  disabled={loading || !prefOrigin.trim() || !prefDest.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#E8654A] hover:bg-[#D75438] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Regenerate Route</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* States: Loading / Error / Complete Interactive Route */}
      <AnimatePresence mode="wait">
        {loading && (
          <motion.div
            key="loading"
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-4 pt-4 border-t border-[#DFEBF2] flex items-center gap-3.5"
          >
            <div className="w-10 h-10 grid place-items-center rounded-full bg-[#E8F5D8] text-[#4D7E26]">
              <Loader2 className="w-5 h-5 animate-spin text-[#2D7DD2]" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#233544]">Building your intelligent route...</p>
              <p className="text-[10px] text-[#708999] mt-0.5">
                Understanding preferences, discovering real stops along the corridor & computing driving legs
              </p>
            </div>
          </motion.div>
        )}

        {error && !loading && (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-4 pt-4 border-t border-[#DFEBF2] flex items-start gap-3"
          >
            <div className="w-8 h-8 flex-shrink-0 grid place-items-center rounded-full bg-rose-100 text-rose-600 text-xs font-bold">
              !
            </div>
            <div>
              <p className="text-xs font-semibold text-rose-700">Could not build route</p>
              <p className="text-[11px] text-rose-600 mt-0.5 leading-relaxed">{error}</p>
            </div>
          </motion.div>
        )}

        {result && !loading && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 pt-4 border-t border-[#DFEBF2] space-y-4"
          >
            {/* Route Overview Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base sm:text-lg font-bold text-[#233544]">{result.distance}</span>
                  <span className="text-[#A0B5C2]">·</span>
                  <span className="text-sm font-medium text-[#416277]">{result.duration}</span>
                  <span className="text-[#A0B5C2]">·</span>
                  <span className="text-xs text-[#648499] font-mono">
                    {result.waypoints.length} stops
                  </span>
                </div>
                <p className="text-xs text-[#5B7384] mt-1 leading-relaxed">{result.summary}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#D3E2EC] text-[#416277] font-mono">
                    <span className={`w-1.5 h-1.5 rounded-full ${result.mode === 'google' ? 'bg-emerald-500' : 'bg-[#2D7DD2]'}`} />
                    {result.providerLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#D3E2EC] text-[#648499] font-mono">
                    {result.aiEngine === 'openai' ? 'AI: OpenAI' : 'Smart NLP Parser'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#D3E2EC] text-[#648499] font-mono">
                    <Clock className="w-2.5 h-2.5" />
                    Depart {result.departureTime}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleSaveRoute}
                  disabled={savingRoute || routeSavedOk}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2B231D] hover:bg-black text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-70"
                >
                  {routeSavedOk ? (
                    <>
                      <BookmarkCheck className="w-3.5 h-3.5 text-[#A8D94D]" />
                      <span>Saved</span>
                    </>
                  ) : (
                    <>
                      <Bookmark className="w-3.5 h-3.5 text-[#E8654A]" />
                      <span>{savingRoute ? 'Saving…' : 'Save Route'}</span>
                    </>
                  )}
                </button>

                {/* Optional secondary Google Maps link */}
                <a
                  href={result.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white hover:bg-[#F5F9FC] border border-[#CFDFEB] text-[#416277] text-[11px] font-medium transition-colors"
                  title="Optional external turn-by-turn navigation"
                >
                  <span>Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            {/* Subtle provider notice when running live OSM fallback */}
            {result.notice && (
              <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E6DDD2] text-[10px] text-[#7A6B5C] leading-relaxed">
                <Info className="w-3.5 h-3.5 text-[#2D7DD2] flex-shrink-0 mt-0.5" />
                <span>{result.notice}</span>
              </div>
            )}

            {/* Category filter chips above the map */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {MAP_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFilter(f.id)}
                  className={`flex-shrink-0 px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    activeFilter === f.id
                      ? 'bg-[#2B231D] text-white'
                      : 'bg-[#E8F1F6] text-[#416277] hover:bg-[#D5E5F0]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* REAL INTERACTIVE MAP inside TripTrail */}
            <RouteMapView
              encodedPolyline={result.encodedPolyline}
              waypoints={result.waypoints}
              recommendedPlaces={result.recommendedPlaces}
              activeFilter={activeFilter}
              selectedPlaceId={selectedPlace?.id || null}
              onSelectPlace={handleSelectPlace}
              highlightedLegIndex={highlightedLeg}
            />

            {/* Selected Waypoint Inspector Card */}
            <AnimatePresence>
              {selectedPlace && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#DDD2C4] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide"
                        style={{
                          background: (CATEGORY_STYLE[selectedPlace.category] || CATEGORY_STYLE.waypoint).bg,
                          color: (CATEGORY_STYLE[selectedPlace.category] || CATEGORY_STYLE.waypoint).color,
                        }}
                      >
                        {selectedPlace.categoryLabel || CATEGORY_STYLE[selectedPlace.category]?.label}
                      </span>
                      {selectedPlace.eta && (
                        <span className="text-[10px] font-mono text-[#6B5D4F]">
                          ETA {selectedPlace.eta}
                        </span>
                      )}
                      {selectedPlace.distanceFromPrev && selectedPlace.category !== 'origin' && (
                        <span className="text-[10px] font-mono text-[#8A7968]">
                          · +{selectedPlace.distanceFromPrev} ({selectedPlace.durationFromPrev})
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1.5 text-sm font-bold text-[#2B231D]">{selectedPlace.name}</h4>
                    {selectedPlace.address && (
                      <p className="text-[11px] text-[#7A6B5C] mt-0.5 line-clamp-2">{selectedPlace.address}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-[#5C4D3C]">
                      {selectedPlace.rating && (
                        <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                          {selectedPlace.rating.toFixed(1)}
                          {selectedPlace.userRatingCount ? ` (${selectedPlace.userRatingCount})` : ''}
                        </span>
                      )}
                      {selectedPlace.priceLevel && <span>{selectedPlace.priceLevel}</span>}
                      {selectedPlace.openNow !== null && selectedPlace.openNow !== undefined && (
                        <span className={selectedPlace.openNow ? 'text-emerald-700 font-medium' : 'text-rose-600'}>
                          {selectedPlace.openNow ? 'Open now' : 'Closed'}
                        </span>
                      )}
                      {selectedPlace.details && <span className="text-[#8A7968]">{selectedPlace.details}</span>}
                      {!selectedPlace.includedInRoute && selectedPlace.distanceFromRouteKm !== undefined && (
                        <span className="text-[#2D7DD2] font-mono">{selectedPlace.distanceFromRouteKm} km off route</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlace(null)
                        setHighlightedLeg(null)
                      }}
                      className="p-1 text-[#8A7968] hover:text-[#2B231D] cursor-pointer"
                      aria-label="Close stop details"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    {selectedPlace.sourceUrl && (
                      <a
                        href={selectedPlace.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#2D7DD2] hover:underline"
                      >
                        <span>Place Info</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Detailed Leg-by-Leg Itinerary Timeline */}
            <div className="rounded-2xl bg-white border border-[#DCE8EF] p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-mono uppercase tracking-wider text-[#5A7588] font-semibold">
                  Journey Itinerary & Driving Legs
                </h3>
                <span className="text-[10px] text-[#829CAE]">Click any stop to locate on map</span>
              </div>

              <div className="space-y-0">
                {result.waypoints.map((wp, idx) => {
                  const meta = CATEGORY_STYLE[wp.category] || CATEGORY_STYLE.waypoint
                  const legAfter = result.legs[idx]
                  const isSelected = selectedPlace?.id === wp.id

                  return (
                    <div key={wp.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectPlace(wp)}
                        className={`w-full text-left flex items-start gap-3 p-2.5 rounded-xl transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#F2F8FC] ring-1 ring-[#2D7DD2]/30' : 'hover:bg-[#F7FAFC]'
                        }`}
                      >
                        <div
                          className="w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-white text-[11px] font-bold shadow-2xs mt-0.5"
                          style={{ background: meta.color }}
                        >
                          {wp.category === 'origin' ? 'A' : wp.category === 'destination' ? 'B' : idx + 1}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#233544] truncate">{wp.name}</p>
                            <span className="text-[10px] font-mono text-[#648499] flex-shrink-0">
                              {wp.eta || ''}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span
                              className="px-1.5 py-0.5 rounded font-semibold uppercase tracking-wide text-[9px]"
                              style={{ background: meta.bg, color: meta.color }}
                            >
                              {wp.categoryLabel || meta.label}
                            </span>
                            {wp.priceLevel && <span className="text-[#6B5D4F]">{wp.priceLevel}</span>}
                            {wp.rating && <span className="text-amber-700 font-medium">★ {wp.rating.toFixed(1)}</span>}
                            {wp.details && <span className="text-[#7A8E9C] truncate max-w-[200px]">{wp.details}</span>}
                          </div>
                        </div>
                      </button>

                      {/* Driving leg connector */}
                      {legAfter && (
                        <button
                          type="button"
                          onClick={() => {
                            setHighlightedLeg(idx)
                            setSelectedPlace(result.waypoints[idx + 1] || null)
                          }}
                          className={`ml-5 pl-5 py-1.5 my-0.5 border-l-2 border-dashed flex items-center gap-2 text-[10px] font-mono transition-colors cursor-pointer ${
                            highlightedLeg === idx
                              ? 'border-[#E8654A] text-[#C9472D] font-semibold'
                              : 'border-[#CFDFEB] text-[#7A8E9C] hover:text-[#2D7DD2]'
                          }`}
                        >
                          <Route className="w-3 h-3 flex-shrink-0" />
                          <span>
                            Leg {legAfter.index}: {legAfter.distance} · {legAfter.duration}
                          </span>
                          <span className="text-[#A0B5C2]">
                            ({legAfter.departureEta} → {legAfter.arrivalEta})
                          </span>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Extra Recommended Places Discovered Along the Route */}
            {recommendedFiltered.length > 0 ? (
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#648499] mb-2">
                  Also Discovered Along Your Corridor ({recommendedFiltered.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                  {recommendedFiltered.slice(0, 10).map((p) => {
                    const meta = CATEGORY_STYLE[p.category] || CATEGORY_STYLE.waypoint
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPlace(p)}
                        className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                          selectedPlace?.id === p.id
                            ? 'bg-[#FAF8F5] border-[#E8654A]'
                            : 'bg-white border-[#E0EAF0] hover:border-[#2D7DD2]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[9px] font-mono uppercase font-semibold px-1.5 py-0.5 rounded"
                            style={{ background: meta.bg, color: meta.color }}
                          >
                            {p.categoryLabel || meta.label}
                          </span>
                          {p.distanceFromRouteKm !== undefined && (
                            <span className="text-[9px] font-mono text-[#829CAE]">
                              {p.distanceFromRouteKm} km away
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-semibold text-[#233544] truncate">{p.name}</p>
                        {(p.rating || p.priceLevel || p.details) && (
                          <p className="text-[10px] text-[#708999] truncate mt-0.5">
                            {[
                              p.rating ? `★ ${p.rating.toFixed(1)}` : '',
                              p.priceLevel || '',
                              p.details || '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : activeFilter !== 'all' && activeFilter !== 'route' && activeCategoryWaypointCount === 0 ? (
              <div className="px-3.5 py-3 rounded-xl bg-[#FAF8F5] border border-dashed border-[#DDD2C4] text-[11px] text-[#7A6B5C]">
                No mapped <span className="font-semibold text-[#2B231D]">{MAP_FILTERS.find((f) => f.id === activeFilter)?.label}</span> locations were returned by OpenStreetMap along this corridor. Try refining your route preferences to include this category or switch back to <button type="button" onClick={() => setActiveFilter('all')} className="underline text-[#2D7DD2] font-medium cursor-pointer">All Stops</button>.
              </div>
            ) : null}
          </motion.div>
        )}

        {!loading && !error && !result && (
          <div className="mt-4 pt-4 border-t border-[#DFEBF2] flex items-center gap-3 text-[#708999]">
            <div className="w-9 h-9 grid place-items-center rounded-xl bg-[#E8F1F6] text-[#678A9F]">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#3E5B6E]">Try a preset or write your natural-language journey</p>
              <p className="text-[10px] text-[#869EAE]">
                Discovers real EV/fuel stops, hotels, food, scenic spots & renders the interactive map right here
              </p>
            </div>
          </div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}
