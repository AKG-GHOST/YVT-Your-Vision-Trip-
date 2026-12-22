import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import { Maximize2 } from 'lucide-react'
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

    points.push([lat / 1e5, lng / 1e5])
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

function matchesFilter(place: RouteWaypoint, filter: string) {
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
  const opacity = isIncluded || isSelected ? 1 : 0.88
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
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const markersRef = useRef<Map<string, L.Marker>>(new Map())

  const decodedCoords = useMemo(() => decodePolyline(encodedPolyline), [encodedPolyline])

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
      attributionControl: true,
    }).setView([12.9716, 77.5946], 7)

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map)

    layerGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
      layerGroupRef.current = null
      markersRef.current.clear()
    }
  }, [])

  // Helper to fit full route
  function handleFitRoute() {
    const map = mapRef.current
    if (!map) return
    if (decodedCoords.length >= 2) {
      map.fitBounds(L.latLngBounds(decodedCoords), { padding: [36, 36], maxZoom: 14 })
    } else if (waypoints.length >= 2) {
      map.fitBounds(
        L.latLngBounds(waypoints.map((w) => [w.lat, w.lng] as [number, number])),
        { padding: [36, 36], maxZoom: 14 }
      )
    }
  }

  // Redraw route polyline, leg highlight & markers whenever data/filter changes
  useEffect(() => {
    const map = mapRef.current
    const group = layerGroupRef.current
    if (!map || !group) return

    group.clearLayers()
    markersRef.current.clear()

    // Base driving polyline with crisp white halo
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
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group)
    } else if (waypoints.length >= 2) {
      L.polyline(
        waypoints.map((w) => [w.lat, w.lng] as [number, number]),
        { color: '#2D7DD2', weight: 3.5, dashArray: '6, 8' }
      ).addTo(group)
    }

    // Highlighted leg straight corridor segment between selected consecutive stops
    if (
      highlightedLegIndex !== null &&
      highlightedLegIndex >= 0 &&
      highlightedLegIndex < waypoints.length - 1
    ) {
      const a = waypoints[highlightedLegIndex]
      const b = waypoints[highlightedLegIndex + 1]
      if (a && b && decodedCoords.length >= 2) {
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

    // Plot recommended (non-routed) corridor stops first so routed waypoints sit on top
    const visiblePlaces = [
      ...recommendedPlaces.filter((p) => matchesFilter(p, activeFilter)),
      ...waypoints.filter((p) => matchesFilter(p, activeFilter) || p.category === 'origin' || p.category === 'destination'),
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
        </div>
      `
      marker.bindPopup(popupHtml, { closeButton: false })
      marker.on('click', () => onSelectPlace(place))
      marker.addTo(group)
      markersRef.current.set(place.id, marker)
    }

    // Fit full route bounds cleanly on new route render
    if (!selectedPlaceId && highlightedLegIndex === null) {
      if (decodedCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(decodedCoords), { padding: [34, 34], maxZoom: 13 })
      } else if (waypoints.length >= 2) {
        map.fitBounds(
          L.latLngBounds(waypoints.map((w) => [w.lat, w.lng] as [number, number])),
          { padding: [34, 34], maxZoom: 13 }
        )
      }
    }
  }, [decodedCoords, waypoints, recommendedPlaces, activeFilter, selectedPlaceId, highlightedLegIndex, onSelectPlace])

  // Smoothly pan & open popup when a user selects a stop from the itinerary or cards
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

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#CFDFEB] shadow-xs bg-[#EFECE6]">
      <div
        ref={containerRef}
        className="triptrail-map w-full h-[320px] sm:h-[390px] z-0"
        aria-label="Interactive TripTrail Route Map"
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
