import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { AlertTriangle, Maximize2, RefreshCw } from 'lucide-react'
import type { RouteWaypoint, StopCategory } from '../types'

type Props = {
  encodedPolyline: string
  waypoints: RouteWaypoint[]
  recommendedPlaces: RouteWaypoint[]
  activeFilter: string
  selectedPlaceId: string | null
  onSelectPlace: (place: RouteWaypoint) => void
  highlightedLegIndex: number | null
}

// Configurable tile provider — defaults to standard OpenStreetMap tiles (no API key required)
const DEFAULT_OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const DEFAULT_OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'

const MAP_TILE_URL = import.meta.env.VITE_MAP_TILE_URL || DEFAULT_OSM_TILE_URL
const MAP_TILE_ATTRIBUTION = import.meta.env.VITE_MAP_TILE_ATTRIBUTION || DEFAULT_OSM_ATTRIBUTION

function isValidCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  )
}

function decodePolyline(encoded: string): [number, number][] {
  if (!encoded) return []
  const points: [number, number][] = []
  let index = 0
  let lat = 0
  let lng = 0

  while (index < encoded.length) {
    let shift = 0
    let result = 0
    let b: number
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20 && index < encoded.length)
    lat += result & 1 ? ~(result >> 1) : result >> 1

    shift = 0
    result = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20 && index < encoded.length)
    lng += result & 1 ? ~(result >> 1) : result >> 1

    const latVal = lat / 1e5
    const lngVal = lng / 1e5
    if (isValidCoord(latVal, lngVal)) {
      points.push([latVal, lngVal])
    }
  }
  return points
}

export const CATEGORY_STYLE: Record<StopCategory, { color: string; bg: string; label: string; glyph: string }> = {
  origin: { color: '#2D7DD2', bg: '#EAF3FC', label: 'Start', glyph: 'S' },
  destination: { color: '#E8654A', bg: '#FCEBE7', label: 'Finish', glyph: 'D' },
  waypoint: { color: '#2B231D', bg: '#EFEAE4', label: 'Stop', glyph: '•' },
  charging: { color: '#2E8B57', bg: '#E6F5EC', label: 'EV Charge', glyph: '⚡' },
  fuel: { color: '#D97706', bg: '#FEF3DC', label: 'Fuel', glyph: '⛽' },
  hotel: { color: '#5B4DB7', bg: '#EEECFB', label: 'Stay', glyph: '⌂' },
  restaurant: { color: '#C9472D', bg: '#FBEAE6', label: 'Dining', glyph: '🍽' },
  cafe: { color: '#9B603A', bg: '#F6ECE4', label: 'Cafe', glyph: '☕' },
  scenic: { color: '#1F7A8C', bg: '#E5F3F6', label: 'Scenic', glyph: '★' },
  rest_stop: { color: '#64748B', bg: '#EDF1F5', label: 'Rest Stop', glyph: 'P' },
}

const FILTER_LABELS: Record<string, string> = {
  all: 'All Stops',
  route: 'Route Stops',
  energy: 'EV / Fuel',
  stays: 'Stays',
  food: 'Food & Cafes',
  scenic: 'Scenic Attractions',
}

export function matchesMapFilter(place: RouteWaypoint, filter: string) {
  if (filter === 'all') return true
  if (filter === 'route') return place.includedInRoute
  if (filter === 'energy') return place.category === 'charging' || place.category === 'fuel'
  if (filter === 'stays') return place.category === 'hotel'
  if (filter === 'food') return place.category === 'restaurant' || place.category === 'cafe' || place.category === 'rest_stop'
  if (filter === 'scenic') return place.category === 'scenic'
  return true
}

function escapeHtml(raw: string) {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function buildMarkerIcon(place: RouteWaypoint, isSelected: boolean) {
  const meta = CATEGORY_STYLE[place.category] || CATEGORY_STYLE.waypoint
  const isEndpoint = place.category === 'origin' || place.category === 'destination'
  const isIncluded = place.includedInRoute
  const size = isSelected ? 36 : isEndpoint ? 32 : isIncluded ? 28 : 22
  const border = isSelected ? '#2B231D' : '#FFFFFF'
  const shadow = isSelected
    ? '0 0 0 4px rgba(232,101,74,0.28), 0 4px 12px rgba(43,35,29,0.28)'
    : '0 2px 8px rgba(43,35,29,0.22)'
  const opacity = isIncluded || isSelected ? 1 : 0.9
  const textContent =
    place.category === 'origin'
      ? 'A'
      : place.category === 'destination'
        ? 'B'
        : place.order && isIncluded
          ? String(place.order)
          : meta.glyph

  const fontSize = textContent.length === 1 && /^[A-Z0-9]$/.test(textContent) ? (isEndpoint ? 12 : 11) : 11

  return L.divIcon({
    className: 'triptrail-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 4)],
    html: `<div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${meta.color};
      color:#fff;
      border:${isSelected ? 3 : 2}px solid ${border};
      box-shadow:${shadow};
      display:flex;
      align-items:center;
      justify-content:center;
      font-family:Inter,system-ui,sans-serif;
      font-weight:700;
      font-size:${fontSize}px;
      line-height:1;
      opacity:${opacity};
      cursor:pointer;
      transition:transform 0.15s ease;
    ">${escapeHtml(textContent)}</div>`,
  })
}

export default function RouteMapView({
  encodedPolyline,
  waypoints,
  recommendedPlaces,
  activeFilter,
  selectedPlaceId,
  onSelectPlace,
  highlightedLegIndex,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const markersRef = useRef<Map<string, L.Marker>>(new Map())
  const lastFittedRouteKeyRef = useRef<string>('')

  const [tileErrorCount, setTileErrorCount] = useState(0)
  const [tileLoadSucceeded, setTileLoadSucceeded] = useState(false)

  const decodedCoords = useMemo(() => decodePolyline(encodedPolyline), [encodedPolyline])

  const validWaypoints = useMemo(
    () => waypoints.filter((w) => isValidCoord(w.lat, w.lng)),
    [waypoints]
  )

  const validRecommended = useMemo(
    () => recommendedPlaces.filter((p) => isValidCoord(p.lat, p.lng)),
    [recommendedPlaces]
  )

  // Stable identity for the current route so re-fitting happens whenever a new route arrives
  const routeKey = useMemo(() => {
    const start = validWaypoints[0]
    const end = validWaypoints[validWaypoints.length - 1]
    return `${encodedPolyline.slice(0, 32)}|${encodedPolyline.length}|${start?.lat ?? ''},${start?.lng ?? ''}|${end?.lat ?? ''},${end?.lng ?? ''}|${validWaypoints.length}`
  }, [encodedPolyline, validWaypoints])

  const filteredCategoryCount = useMemo(() => {
    if (activeFilter === 'all' || activeFilter === 'route') return -1
    const recCount = validRecommended.filter((p) => matchesMapFilter(p, activeFilter)).length
    const wpCount = validWaypoints.filter(
      (p) => matchesMapFilter(p, activeFilter) && p.category !== 'origin' && p.category !== 'destination'
    ).length
    return recCount + wpCount
  }, [activeFilter, validRecommended, validWaypoints])

  function attachTileLayer(map: L.Map) {
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current)
      tileLayerRef.current = null
    }
    setTileErrorCount(0)

    const layer = L.tileLayer(MAP_TILE_URL, {
      attribution: MAP_TILE_ATTRIBUTION,
      maxZoom: 19,
      minZoom: 2,
      crossOrigin: true,
    })

    layer.on('tileload', () => {
      setTileLoadSucceeded(true)
      setTileErrorCount(0)
    })

    layer.on('tileerror', () => {
      setTileErrorCount((prev) => prev + 1)
    })

    layer.addTo(map)
    tileLayerRef.current = layer
  }

  function handleRetryTiles() {
    const map = mapRef.current
    if (!map) return
    attachTileLayer(map)
    map.invalidateSize()
  }

  // Initialize Leaflet map once with OpenStreetMap tiles and proper ResizeObserver handling
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const initialCenter: [number, number] =
      decodedCoords.length > 0
        ? decodedCoords[Math.floor(decodedCoords.length / 2)]
        : validWaypoints.length > 0
          ? [validWaypoints[0].lat, validWaypoints[0].lng]
          : [20.5937, 78.9629] // neutral world/regional fallback only when no coordinates exist yet

    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
      attributionControl: true,
      worldCopyJump: true,
    }).setView(initialCenter, validWaypoints.length > 0 ? 7 : 4)

    attachTileLayer(map)
    layerGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    // Ensure Leaflet recalculates dimensions cleanly after animations/tab changes/resizes
    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize()
    }, 180)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize()
      })
      resizeObserver.observe(containerRef.current)
    }

    return () => {
      window.clearTimeout(invalidateTimer)
      resizeObserver?.disconnect()
      map.remove()
      mapRef.current = null
      tileLayerRef.current = null
      layerGroupRef.current = null
      markersRef.current.clear()
      lastFittedRouteKeyRef.current = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fit full route bounds
  function handleFitRoute() {
    const map = mapRef.current
    if (!map) return
    map.invalidateSize()
    if (decodedCoords.length >= 2) {
      map.fitBounds(L.latLngBounds(decodedCoords), { padding: [36, 36], maxZoom: 14 })
    } else if (validWaypoints.length >= 2) {
      map.fitBounds(
        L.latLngBounds(validWaypoints.map((w) => [w.lat, w.lng] as [number, number])),
        { padding: [36, 36], maxZoom: 14 }
      )
    } else if (validWaypoints.length === 1) {
      map.setView([validWaypoints[0].lat, validWaypoints[0].lng], 12)
    }
  }

  // Redraw route polyline, leg highlight & real markers whenever data or filters change
  useEffect(() => {
    const map = mapRef.current
    const group = layerGroupRef.current
    if (!map || !group) return

    group.clearLayers()
    markersRef.current.clear()

    // Draw actual road-following OSRM/Google polyline with white halo for readability
    if (decodedCoords.length >= 2) {
      L.polyline(decodedCoords, {
        color: '#FFFFFF',
        weight: 8,
        opacity: 0.9,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group)

      L.polyline(decodedCoords, {
        color: '#2D7DD2',
        weight: 4.5,
        opacity: 0.94,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group)
    }

    // Highlight selected driving leg along the actual road polyline
    if (
      highlightedLegIndex !== null &&
      highlightedLegIndex >= 0 &&
      highlightedLegIndex < validWaypoints.length - 1 &&
      decodedCoords.length >= 2
    ) {
      const a = validWaypoints[highlightedLegIndex]
      const b = validWaypoints[highlightedLegIndex + 1]
      if (a && b) {
        const nearestIdx = (lat: number, lng: number) => {
          let best = 0
          let bestD = Infinity
          for (let i = 0; i < decodedCoords.length; i++) {
            const d = Math.hypot(decodedCoords[i][0] - lat, decodedCoords[i][1] - lng)
            if (d < bestD) {
              bestD = d
              best = i
            }
          }
          return best
        }
        const i1 = nearestIdx(a.lat, a.lng)
        const i2 = nearestIdx(b.lat, b.lng)
        const seg = decodedCoords.slice(Math.min(i1, i2), Math.max(i1, i2) + 1)
        if (seg.length >= 2) {
          L.polyline(seg, {
            color: '#E8654A',
            weight: 6,
            opacity: 0.95,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group)
        }
      }
    }

    // Plot recommended corridor POIs beneath routed waypoints so A/B & numbered stops stay prominent
    const visiblePlaces = [
      ...validRecommended.filter((p) => matchesMapFilter(p, activeFilter)),
      ...validWaypoints.filter(
        (p) => matchesMapFilter(p, activeFilter) || p.category === 'origin' || p.category === 'destination'
      ),
    ]

    for (const place of visiblePlaces) {
      const isSelected = place.id === selectedPlaceId
      const marker = L.marker([place.lat, place.lng], {
        icon: buildMarkerIcon(place, isSelected),
        zIndexOffset: isSelected ? 1000 : place.includedInRoute ? 500 : 100,
      })

      const meta = CATEGORY_STYLE[place.category] || CATEGORY_STYLE.waypoint
      const popupHtml = `
        <div style="min-width:170px;max-width:230px;">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
            <span style="display:inline-block;padding:2px 6px;border-radius:999px;background:${meta.bg};color:${meta.color};font-size:9px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">
              ${escapeHtml(place.categoryLabel || meta.label)}
            </span>
            ${place.eta ? `<span style="font-size:10px;color:#8a7968;font-family:monospace;">ETA ${escapeHtml(place.eta)}</span>` : ''}
          </div>
          <div style="font-weight:700;font-size:12px;color:#2b231d;line-height:1.3;">${escapeHtml(place.name)}</div>
          ${place.distanceFromPrev && place.category !== 'origin' ? `<div style="font-size:10px;color:#6b5d4f;margin-top:3px;">+${escapeHtml(place.distanceFromPrev)} · ${escapeHtml(place.durationFromPrev || '')} from prev stop</div>` : ''}
          ${place.rating ? `<div style="font-size:10px;color:#9e5a14;margin-top:2px;">★ ${place.rating.toFixed(1)}${place.userRatingCount ? ` (${place.userRatingCount})` : ''}${place.priceLevel ? ` · ${escapeHtml(place.priceLevel)}` : ''}</div>` : place.priceLevel ? `<div style="font-size:10px;color:#6b5d4f;margin-top:2px;">${escapeHtml(place.priceLevel)}</div>` : ''}
          ${place.details ? `<div style="font-size:10px;color:#8a7968;margin-top:3px;">${escapeHtml(place.details)}</div>` : ''}
          <div style="font-size:9px;color:#a89682;font-family:monospace;margin-top:4px;">${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}</div>
        </div>
      `
      marker.bindPopup(popupHtml, { closeButton: false })
      marker.on('click', () => onSelectPlace(place))
      marker.addTo(group)
      markersRef.current.set(place.id, marker)
    }

    // Auto-fit bounds whenever a NEW route is loaded
    if (routeKey !== lastFittedRouteKeyRef.current) {
      map.invalidateSize()
      if (decodedCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(decodedCoords), { padding: [34, 34], maxZoom: 13 })
        lastFittedRouteKeyRef.current = routeKey
      } else if (validWaypoints.length >= 2) {
        map.fitBounds(
          L.latLngBounds(validWaypoints.map((w) => [w.lat, w.lng] as [number, number])),
          { padding: [34, 34], maxZoom: 13 }
        )
        lastFittedRouteKeyRef.current = routeKey
      } else if (validWaypoints.length === 1) {
        map.setView([validWaypoints[0].lat, validWaypoints[0].lng], 12)
        lastFittedRouteKeyRef.current = routeKey
      }
    }
  }, [decodedCoords, validWaypoints, validRecommended, activeFilter, selectedPlaceId, highlightedLegIndex, onSelectPlace, routeKey])

  // Smoothly pan & open popup when a user clicks a stop from the itinerary or corridor cards
  useEffect(() => {
    const map = mapRef.current
    if (!map || !selectedPlaceId) return
    const marker = markersRef.current.get(selectedPlaceId)
    if (marker) {
      const pos = marker.getLatLng()
      map.panTo(pos, { animate: true, duration: 0.45 })
      marker.openPopup()
    }
  }, [selectedPlaceId])

  const showTileWarning = tileErrorCount >= 4 && !tileLoadSucceeded
  const hasMissingRoadGeometry = validWaypoints.length >= 2 && decodedCoords.length < 2

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#CFDFEB] shadow-xs bg-[#F2EFE9]">
      <div
        ref={containerRef}
        className="triptrail-map w-full h-[320px] sm:h-[390px] z-0"
        aria-label="Interactive TripTrail OpenStreetMap Route Map"
      />

      {/* Fit route control */}
      <button
        type="button"
        onClick={handleFitRoute}
        className="absolute top-3 right-3 z-[400] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FAF8F5]/95 hover:bg-white border border-[#DDD2C4] text-[10px] font-semibold text-[#2B231D] shadow-sm transition-colors cursor-pointer"
        title="Fit entire route"
      >
        <Maximize2 className="w-3 h-3 text-[#2D7DD2]" />
        <span>Fit Route</span>
      </button>

      {/* Honest empty-state pill when a specific category filter has no mapped locations */}
      {filteredCategoryCount === 0 && (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-[400] px-3 py-1.5 rounded-full bg-[#FAF8F5]/95 border border-[#DDD2C4] text-[10px] font-medium text-[#6B5D4F] shadow-sm whitespace-nowrap">
          No mapped {FILTER_LABELS[activeFilter] || 'locations'} found along this route.
        </div>
      )}

      {/* Honest notice when routing service did not supply road geometry */}
      {hasMissingRoadGeometry && (
        <div className="px-3 py-2 bg-amber-50 border-t border-amber-200 flex items-center gap-2 text-[10px] text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 text-amber-600" />
          <span>Road-following route geometry could not be retrieved. Showing verified stop locations only.</span>
        </div>
      )}

      {/* Visible tile-load failure banner (never hidden via CSS) */}
      {showTileWarning && (
        <div className="px-3 py-2 bg-rose-50 border-t border-rose-200 flex items-center justify-between gap-2 text-[10px] text-rose-700">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>Map tiles could not be loaded from OpenStreetMap. Check your connection or try again.</span>
          </span>
          <button
            type="button"
            onClick={handleRetryTiles}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-rose-200 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer flex-shrink-0"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Compact color legend */}
      <div className="px-3 py-2 bg-[#FAF8F5]/95 border-t border-[#E6DFD6] flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#6B5D4F]">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2D7DD2]" /> Start
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#E8654A]" /> Finish
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2E8B57]" /> EV
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Fuel
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#5B4DB7]" /> Stay
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#C9472D]" /> Dining
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#1F7A8C]" /> Scenic
        </span>
      </div>
    </div>
  )
}
