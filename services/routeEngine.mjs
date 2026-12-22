/**
 * TripTrail Intelligent Route Curator Engine
 *
 * Architecture:
 * 1. Intent Extraction: OpenAI (when OPENAI_API_KEY is set) -> Smart deterministic NLP parser fallback.
 * 2. Primary Routing & Discovery: Google Routes API v2 + Google Places API (New) (when GOOGLE_MAPS_API_KEY is set).
 * 3. Transparent Live Fallback: OpenStreetMap Nominatim + OSRM Routing + Overpass/Nominatim POI discovery
 *    (zero hardcoded cities, zero fake coordinates, zero imaginary distances).
 *
 * All API keys remain strictly on the server and are never exposed to frontend code.
 */

const REQUEST_TIMEOUT_MS = 12000
const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

// ── Utilities ─────────────────────────────────────────────────────

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function formatDistance(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return '0 km'
  if (meters < 1000) return `${Math.round(meters)} m`
  const km = meters / 1000
  return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min'
  const totalMin = Math.round(seconds / 60)
  const hrs = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  if (hrs === 0) return `${mins} min`
  if (mins === 0) return `${hrs} hr`
  return `${hrs} hr ${mins} min`
}

export function parseGoogleDuration(durationStr) {
  if (!durationStr) return 0
  if (typeof durationStr === 'number') return durationStr
  const match = String(durationStr).match(/^(\d+(?:\.\d+)?)s$/)
  return match ? Math.round(parseFloat(match[1])) : 0
}

export function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== 'string') return []
  const points = []
  let index = 0
  let lat = 0
  let lng = 0

  while (index < encoded.length) {
    let shift = 0
    let result = 0
    let b
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20 && index < encoded.length)
    const dLat = result & 1 ? ~(result >> 1) : result >> 1
    lat += dLat

    shift = 0
    result = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20 && index < encoded.length)
    const dLng = result & 1 ? ~(result >> 1) : result >> 1
    lng += dLng

    points.push({ lat: lat / 1e5, lng: lng / 1e5 })
  }
  return points
}

export function encodePolyline(points) {
  const encodeSigned = (val) => {
    let num = Math.round(val * 1e5)
    num = num < 0 ? ~(num << 1) : num << 1
    let out = ''
    while (num >= 0x20) {
      out += String.fromCharCode((0x20 | (num & 0x1f)) + 63)
      num >>= 5
    }
    out += String.fromCharCode(num + 63)
    return out
  }

  let prevLat = 0
  let prevLng = 0
  let result = ''
  for (const p of points) {
    result += encodeSigned(p.lat - prevLat)
    result += encodeSigned(p.lng - prevLng)
    prevLat = p.lat
    prevLng = p.lng
  }
  return result
}

function computeBounds(points) {
  if (!points.length) {
    return { south: 12.0, west: 75.0, north: 13.5, east: 78.0 }
  }
  let south = Infinity
  let north = -Infinity
  let west = Infinity
  let east = -Infinity
  for (const p of points) {
    if (p.lat < south) south = p.lat
    if (p.lat > north) north = p.lat
    if (p.lng < west) west = p.lng
    if (p.lng > east) east = p.lng
  }
  return { south, west, north, east }
}

function sampleRoutePoints(points, count = 4) {
  if (!points.length) return []
  if (points.length <= count) return points
  const samples = []
  for (let i = 1; i <= count; i++) {
    const idx = Math.min(
      points.length - 1,
      Math.max(0, Math.round((points.length - 1) * (i / (count + 1))))
    )
    samples.push(points[idx])
  }
  return samples
}

function projectAlongPolyline(point, polylinePoints) {
  if (!polylinePoints.length) return { index: 0, ratio: 0, distKm: 0 }
  let bestIdx = 0
  let bestDist = Infinity
  // Step smartly for long polylines
  const step = Math.max(1, Math.floor(polylinePoints.length / 250))
  for (let i = 0; i < polylinePoints.length; i += step) {
    const d = haversineKm(point.lat, point.lng, polylinePoints[i].lat, polylinePoints[i].lng)
    if (d < bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return {
    index: bestIdx,
    ratio: polylinePoints.length > 1 ? bestIdx / (polylinePoints.length - 1) : 0,
    distKm: bestDist,
  }
}

function formatArrivalClock(departureTimeStr, offsetSeconds) {
  const base = /^(\d{1,2}):(\d{2})$/.exec(departureTimeStr || '08:00')
  const startH = base ? Math.min(23, Math.max(0, parseInt(base[1], 10))) : 8
  const startM = base ? Math.min(59, Math.max(0, parseInt(base[2], 10))) : 0
  const totalMinutes = startH * 60 + startM + Math.round(offsetSeconds / 60)
  const dayOffset = Math.floor(totalMinutes / (24 * 60))
  const mod = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60)
  const hh = Math.floor(mod / 60)
  const mm = mod % 60
  const period = hh >= 12 ? 'PM' : 'AM'
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  const clock = `${h12}:${String(mm).padStart(2, '0')} ${period}`
  return dayOffset > 0 ? `${clock} (+${dayOffset}d)` : clock
}

function buildMapsUrl(waypoints) {
  if (!waypoints || waypoints.length < 2) return 'https://www.google.com/maps'
  const fmt = (w) => (w.name ? `${w.name}, ${w.address || ''}`.replace(/,\s*$/, '') : `${w.lat},${w.lng}`)
  const origin = encodeURIComponent(fmt(waypoints[0]))
  const destination = encodeURIComponent(fmt(waypoints[waypoints.length - 1]))
  const mids = waypoints
    .slice(1, -1)
    .filter((w) => w.includedInRoute !== false)
    .slice(0, 8)
    .map((w) => fmt(w))
    .join('|')
  const wpParam = mids ? `&waypoints=${encodeURIComponent(mids)}` : ''
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${wpParam}`
}

function deduplicatePlaces(places, minGapKm = 0.8) {
  const unique = []
  for (const p of places) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
    const normName = String(p.name || '').trim().toLowerCase()
    const isDup = unique.some((u) => {
      if (p.placeId && u.placeId && p.placeId === u.placeId) return true
      const dist = haversineKm(p.lat, p.lng, u.lat, u.lng)
      if (dist < 0.15) return true
      if (normName && u.name.trim().toLowerCase() === normName && dist < minGapKm * 3) return true
      return false
    })
    if (!isDup) unique.push(p)
  }
  return unique
}

// ── Natural-Language Intent Parsing ───────────────────────────────

const SCENIC_PATTERNS = [
  { regex: /coffee\s*(?:plantations?|estates?|trails?|farms?)/i, label: 'coffee plantation', query: 'coffee plantation' },
  { regex: /tea\s*(?:gardens?|estates?|plantations?|hills?)/i, label: 'tea estate', query: 'tea estate' },
  { regex: /waterfalls?|falls/i, label: 'waterfall', query: 'waterfall' },
  { regex: /beach(?:es)?|coastal|coastline|seaside/i, label: 'beach', query: 'beach' },
  { regex: /view\s*points?|lookouts?|scenic\s*views?|mist\s*pass(?:es)?|passes/i, label: 'viewpoint', query: 'scenic viewpoint' },
  { regex: /temples?|shrines?|churches?|monaster(?:y|ies)/i, label: 'temple', query: 'temple' },
  { regex: /forts?|palaces?|heritage|monuments?|historic/i, label: 'heritage site', query: 'heritage fort palace' },
  { regex: /lakes?|reservoirs?|backwaters?/i, label: 'lake', query: 'lake viewpoint' },
  { regex: /national\s*parks?|wildlife|sanctuar(?:y|ies)|forests?/i, label: 'nature reserve', query: 'wildlife sanctuary' },
  { regex: /dams?|rivers?/i, label: 'river/dam', query: 'scenic dam' },
  { regex: /hills?|mountains?|valleys?|peaks?|ghats?/i, label: 'hill viewpoint', query: 'hill viewpoint' },
  { regex: /vineyards?|winer(?:y|ies)/i, label: 'vineyard', query: 'vineyard' },
]

const NON_PLACE_CLAUSE_REGEX =
  /\b(scenic|coffee|tea|plantation|estate|ev|electric|charging|charger|fuel|petrol|diesel|gas|station|hotel|stay|accommodation|resort|homestay|hostel|budget|affordable|cheap|luxury|boutique|restaurant|cafe|coffee shop|food|eat|dining|lunch|dinner|breakfast|dhaba|bakery|rest\s*stop|beach|waterfall|temple|fort|heritage|viewpoint|mist\s*pass|wildlife|national\s*park|lake|backwater|road|highway|toll|route|trail|include|including|without|avoid|prefer|good|best|nice|places?|stops?|options?|along|on\s+the\s+way|spots?)\b/i

function cleanPlaceCandidate(raw) {
  if (!raw) return ''
  let s = String(raw).trim()
  // Strip leading verbs & filler phrases
  s = s.replace(
    /^(?:please\s+)?(?:plan\s+(?:a\s+)?(?:trip|route|drive|journey|road\s*trip)\s+)?(?:travel(?:ling|ing)?|drive|driving|go|going|head|heading|ride|riding|trip|road\s*trip|route|journey|start(?:ing)?)\s+(?:from\s+)?/i,
    ''
  )
  s = s.replace(/^(?:from|via|through|around|at|to|near|past)\s+/i, '')
  // Strip trailing modifier clauses
  s = s.split(/\s+(?:with|include|including|and\s+include|featuring|plus|avoiding|avoid|by\s+(?:ev|car|electric|bike|petrol|diesel|hybrid)|using|preferring|for|where|so\s+i)\b/i)[0]
  // Strip trailing descriptive words like "coffee trail", "beach stops", "heritage run"
  s = s.replace(
    /\s+(?:coffee\s+trail|heritage\s+run|beach\s+stops?|scenic\s+route|road\s+trip|loop|trail|drive|trip|stops?|route|run|tour|escape|weekend|getaway|itinerary|journey)$/i,
    ''
  )
  // Trim punctuation and extra whitespace
  s = s.replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '').replace(/\s+/g, ' ')
  if (s.length < 2 || s.length > 60) return ''
  return s
}

function isLikelyRealPlace(text) {
  if (!text) return false
  const cleaned = text.trim()
  if (cleaned.length < 2) return false
  // Pure generic preference phrase like "EV charging stations" or "affordable hotels"
  const words = cleaned.split(/\s+/)
  if (words.length > 4) return false
  if (NON_PLACE_CLAUSE_REGEX.test(cleaned)) {
    // Allow if it starts with a capitalized city/town name before generic descriptor, e.g. already stripped
    const lower = cleaned.toLowerCase()
    const fullyGeneric = [
      'scenic', 'coffee', 'tea', 'plantation', 'plantations', 'estate', 'estates',
      'ev', 'charging', 'station', 'stations', 'fuel', 'petrol', 'diesel', 'gas',
      'hotel', 'hotels', 'affordable', 'budget', 'cheap', 'luxury', 'boutique', 'resort',
      'stay', 'stays', 'accommodation', 'restaurant', 'restaurants', 'cafe', 'cafes',
      'food', 'eat', 'dining', 'rest', 'stop', 'stops', 'beach', 'beaches', 'waterfall',
      'waterfalls', 'temple', 'temples', 'heritage', 'viewpoint', 'viewpoints', 'good',
      'places', 'best', 'nice', 'and', 'with', 'include', 'along', 'the', 'way', 'mist',
      'passes', 'pass', 'roads', 'highways', 'tolls', 'electric', 'vehicle', 'car', 'bike',
    ]
    const nonGenericWords = words.filter((w) => !fullyGeneric.includes(w.toLowerCase().replace(/[^a-z]/g, '')))
    return nonGenericWords.length >= 1 && words.length <= 2
  }
  return true
}

function parseIntentLocally(prompt, userDefaults = {}) {
  const text = String(prompt || '').trim()
  const lower = text.toLowerCase()

  // Extract vehicle & fuel/EV needs
  let vehicleType = userDefaults.preferred_vehicle || 'car'
  let needsCharging = false
  let needsFuel = false

  if (/\b(ev|electric\s*(?:vehicle|car|suv|bike)?|tesla|nexon\s*ev|mg\s*zs|charging\s*station|ev\s*charg|fast\s*charg|supercharg)\b/i.test(text)) {
    vehicleType = 'ev'
    needsCharging = true
  } else if (/\b(petrol|diesel|fuel\s*station|gas\s*station|refuel|bunk)\b/i.test(text)) {
    if (vehicleType === 'ev') vehicleType = 'car'
    needsFuel = true
  } else if (/\b(motorcycle|motorbike|royal\s*enfield|bike\s*trip)\b/i.test(text)) {
    vehicleType = 'bike'
  } else if (/\bhybrid\b/i.test(text)) {
    vehicleType = 'hybrid'
  }

  // Extract accommodation preference
  const needsHotels = /\b(hotel|hotels|stay|stays|accommodation|resort|resorts|homestay|hostel|lodg(?:e|ing)|overnight|night\s*stay|motel|villa|inn|airbnb)\b/i.test(text)
  let hotelPreference = 'balanced'
  if (/\b(affordable|budget|cheap|econom(?:y|ical)|value|pocket[\s-]friendly|hostel|backpacker|low[\s-]cost)\b/i.test(text)) {
    hotelPreference = 'affordable'
  } else if (/\b(luxury|5[\s-]star|five[\s-]star|boutique|premium|upscale|high[\s-]end|heritage\s*hotel|spa\s*resort)\b/i.test(text)) {
    hotelPreference = 'luxury'
  } else if (/\b(homestay|farmstay|estate\s*stay|cottage|cabin)\b/i.test(text)) {
    hotelPreference = 'boutique'
  }

  // Extract food / cafe / rest stops
  const needsFood = /\b(restaurants?|eat|food|dining|lunch|dinner|breakfast|brunch|cafes?|coffee\s*shops?|tea\s*shops?|baker(?:y|ies)|dhabas?|eater(?:y|ies)|local\s*cuisine|street\s*food)\b/i.test(text)
  const foodPreferences = []
  if (/\b(cafes?|coffee\s*shops?|baker(?:y|ies)|tea\s*shops?|roaster(?:y|ies))\b/i.test(text)) foodPreferences.push('cafe')
  if (/\b(restaurants?|eat|food|dining|lunch|dinner|breakfast|brunch|dhabas?|cuisine|eater(?:y|ies))\b/i.test(text)) foodPreferences.push('restaurant')
  if (needsFood && !foodPreferences.length) foodPreferences.push('restaurant')

  const needsRestStops = /\b(rest\s*(?:stops?|areas?)|pit\s*stops?|breaks?|freshen\s*up|washrooms?|highway\s*stops?|service\s*areas?)\b/i.test(text)

  // Extract scenic & route modifiers
  const scenicKeywords = []
  for (const p of SCENIC_PATTERNS) {
    if (p.regex.test(text)) scenicKeywords.push(p.query)
  }
  const scenicRoute =
    scenicKeywords.length > 0 ||
    /\b(scenic|backroad|countryside|coastal\s*road|hill\s*road|ghat|winding|nature|sightseeing|explore|attractions?|visit)\b/i.test(text)
  const avoidTolls = /\b(avoid|no|without)\s+tolls?\b/i.test(text)
  const avoidHighways = /\b(avoid|no|without)\s+(?:highways?|expressways?|motorways?|freeways?)\b/i.test(text)

  // Extract explicit origin, intermediate destinations, destination
  let origin = ''
  let destination = ''
  const intermediateDestinations = []

  // First try arrow/then chained itinerary: "Bengaluru -> Mysuru -> Coorg" OR "Mumbai to Lonavala then Mahabaleshwar"
  const primaryOnly = text
    .split(/\s*(?:,|;|\binclud(?:e|ing)\b|\bfeaturing\b|\bplus\b|\band\s+include\b|\band\s+stop\b)\s*/i)[0]
    .trim()
  const arrowParts = primaryOnly.split(/\s*(?:->|→|➜|—>|\band\s+then\b|\bthen\b)\s*/i)
  if (arrowParts.length >= 2) {
    // Expand first segment if written as "Mumbai to Lonavala"
    const expanded = []
    for (const part of arrowParts) {
      const toSplit = part.split(/\s+\b(?:to|towards)\b\s+/i)
      if (toSplit.length === 2 && expanded.length === 0) {
        expanded.push(cleanPlaceCandidate(toSplit[0]), cleanPlaceCandidate(toSplit[1]))
      } else {
        expanded.push(cleanPlaceCandidate(part))
      }
    }
    const cleanedParts = expanded.filter((p) => isLikelyRealPlace(p))
    if (cleanedParts.length >= 2) {
      origin = cleanedParts[0]
      destination = cleanedParts[cleanedParts.length - 1]
      for (const mid of cleanedParts.slice(1, -1)) {
        if (
          mid.toLowerCase() !== origin.toLowerCase() &&
          mid.toLowerCase() !== destination.toLowerCase() &&
          !intermediateDestinations.some((x) => x.toLowerCase() === mid.toLowerCase())
        ) {
          intermediateDestinations.push(mid)
        }
      }
    }
  }

  // Next try "from X to Y" or "X to Y"
  if (!origin || !destination) {
    // Isolate the primary route clause before any comma / "with" / "include"
    const primaryClause = text
      .split(/\s*(?:,|;|\binclud(?:e|ing)\b|\bwith\b|\bfeaturing\b|\bplus\b|\balso\b|\band\s+include\b|\band\s+stop\b|\bmaking\s+stops?\b)\s*/i)[0]
      .trim()

    const fromToMatch = primaryClause.match(
      /(?:from\s+)?([A-Za-z][A-Za-z\s.'-]{1,40}?)\s+(?:to|towards|until|till)\s+([A-Za-z][A-Za-z\s.'-]{1,45}?)(?:\s+(?:via|through|stopping\s+at|stop\s+at)\s+([A-Za-z][A-Za-z\s.,&'-]{1,60}))?$/i
    )
    if (fromToMatch) {
      const o = cleanPlaceCandidate(fromToMatch[1])
      const d = cleanPlaceCandidate(fromToMatch[2])
      if (o && d) {
        origin = o
        destination = d
      }
      if (fromToMatch[3]) {
        const viaChunks = fromToMatch[3].split(/\s*(?:,|&|\band\b|\bthen\b)\s*/i)
        for (const chunk of viaChunks) {
          const v = cleanPlaceCandidate(chunk)
          if (v && isLikelyRealPlace(v)) {
            intermediateDestinations.push(v)
          }
        }
      }
    }
  }

  // Also check explicit "via <place>" anywhere in the full text
  const viaGlobal = text.match(/\b(?:via|through|passing\s+through)\s+([A-Za-z][A-Za-z\s.'-]{1,35}?)(?=,|;|\.|\band\b|\bwith\b|\binclud|\bavoid|\bfor\b|$)/i)
  if (viaGlobal) {
    const viaPlace = cleanPlaceCandidate(viaGlobal[1])
    if (
      viaPlace &&
      isLikelyRealPlace(viaPlace) &&
      viaPlace.toLowerCase() !== origin.toLowerCase() &&
      viaPlace.toLowerCase() !== destination.toLowerCase() &&
      !intermediateDestinations.some((m) => m.toLowerCase() === viaPlace.toLowerCase())
    ) {
      intermediateDestinations.push(viaPlace)
    }
  }

  // Also check "stop at <place>"
  const stopAtMatches = [...text.matchAll(/\bstop(?:ping)?\s+at\s+([A-Za-z][A-Za-z\s.'-]{1,35}?)(?=,|;|\.|\band\b|\bwith\b|\binclud|$)/gi)]
  for (const m of stopAtMatches) {
    const sp = cleanPlaceCandidate(m[1])
    if (sp && isLikelyRealPlace(sp) && !intermediateDestinations.some((x) => x.toLowerCase() === sp.toLowerCase())) {
      intermediateDestinations.push(sp)
    }
  }

  // Special requirements list
  const specialRequirements = []
  if (/\bfamily|kids?|children\b/i.test(lower)) specialRequirements.push('Family-friendly stops')
  if (/\bpet[\s-]friendly|dog\b/i.test(lower)) specialRequirements.push('Pet-friendly stops')
  if (/\bvegetarian|veg\b/i.test(lower)) specialRequirements.push('Vegetarian dining preferred')
  if (/\bvegan\b/i.test(lower)) specialRequirements.push('Vegan dining preferred')
  if (/\baccessible|wheelchair\b/i.test(lower)) specialRequirements.push('Wheelchair accessible')
  if (/\bphotography|photo\s*spots?|sunrise|sunset\b/i.test(lower)) specialRequirements.push('Photography & golden-hour spots')
  if (/\bnight\s*drive|avoid\s*night\b/i.test(lower)) specialRequirements.push('Time-aware driving schedule')
  if (/\bfastest|quickest|direct\b/i.test(lower)) specialRequirements.push('Fastest practical route')

  return {
    origin,
    destination,
    intermediateDestinations: intermediateDestinations.slice(0, 4),
    scenicRoute,
    scenicKeywords: [...new Set(scenicKeywords)].slice(0, 4),
    vehicleType,
    needsCharging,
    needsFuel,
    needsHotels,
    hotelPreference,
    needsFood,
    foodPreferences,
    needsRestStops,
    avoidTolls,
    avoidHighways,
    departureTime: '07:30',
    specialRequirements,
    summary: '',
  }
}

export async function parseItineraryIntent(prompt, overrides = {}, userDefaults = {}) {
  let intent = parseIntentLocally(prompt, userDefaults)
  let aiEngine = 'nlp'

  if (process.env.OPENAI_API_KEY) {
    try {
      const aiRes = await fetchWithTimeout(
        'https://api.openai.com/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  'You are a travel route planning assistant. Extract structured driving requirements from the user request. Do NOT invent fictional places. Return ONLY valid JSON with these exact keys:\n' +
                  '{\n' +
                  '  "origin": "starting city/place string (empty if unspecified)",\n' +
                  '  "destination": "final city/place string (empty if unspecified)",\n' +
                  '  "intermediateDestinations": ["explicit named cities/towns to pass through, max 4"],\n' +
                  '  "scenicRoute": boolean,\n' +
                  '  "scenicKeywords": ["specific scenic/activity terms user wants e.g. coffee plantation, waterfall, beach, fort"],\n' +
                  '  "vehicleType": "car" | "ev" | "hybrid" | "bike",\n' +
                  '  "needsCharging": boolean,\n' +
                  '  "needsFuel": boolean,\n' +
                  '  "needsHotels": boolean,\n' +
                  '  "hotelPreference": "affordable" | "balanced" | "boutique" | "luxury",\n' +
                  '  "needsFood": boolean,\n' +
                  '  "foodPreferences": ["restaurant", "cafe"],\n' +
                  '  "needsRestStops": boolean,\n' +
                  '  "avoidTolls": boolean,\n' +
                  '  "avoidHighways": boolean,\n' +
                  '  "departureTime": "HH:MM" (24h, default "07:30"),\n' +
                  '  "specialRequirements": ["short strings for any other requirements mentioned"],\n' +
                  '  "summary": "1 concise sentence describing this personalized route plan"\n' +
                  '}',
              },
              { role: 'user', content: prompt },
            ],
          }),
        },
        10000
      )

      if (aiRes.ok) {
        const aiData = await aiRes.json()
        const parsed = JSON.parse(aiData.choices?.[0]?.message?.content || '{}')
        if (parsed && typeof parsed === 'object') {
          intent = {
            ...intent,
            origin: parsed.origin || intent.origin,
            destination: parsed.destination || intent.destination,
            intermediateDestinations: Array.isArray(parsed.intermediateDestinations)
              ? parsed.intermediateDestinations.filter(Boolean).slice(0, 4)
              : intent.intermediateDestinations,
            scenicRoute: typeof parsed.scenicRoute === 'boolean' ? parsed.scenicRoute : intent.scenicRoute,
            scenicKeywords: Array.isArray(parsed.scenicKeywords)
              ? parsed.scenicKeywords.filter(Boolean).slice(0, 4)
              : intent.scenicKeywords,
            vehicleType: ['car', 'ev', 'hybrid', 'bike'].includes(parsed.vehicleType)
              ? parsed.vehicleType
              : intent.vehicleType,
            needsCharging: typeof parsed.needsCharging === 'boolean' ? parsed.needsCharging : intent.needsCharging,
            needsFuel: typeof parsed.needsFuel === 'boolean' ? parsed.needsFuel : intent.needsFuel,
            needsHotels: typeof parsed.needsHotels === 'boolean' ? parsed.needsHotels : intent.needsHotels,
            hotelPreference: ['affordable', 'balanced', 'boutique', 'luxury'].includes(parsed.hotelPreference)
              ? parsed.hotelPreference
              : intent.hotelPreference,
            needsFood: typeof parsed.needsFood === 'boolean' ? parsed.needsFood : intent.needsFood,
            foodPreferences: Array.isArray(parsed.foodPreferences)
              ? parsed.foodPreferences.filter(Boolean)
              : intent.foodPreferences,
            needsRestStops: typeof parsed.needsRestStops === 'boolean' ? parsed.needsRestStops : intent.needsRestStops,
            avoidTolls: typeof parsed.avoidTolls === 'boolean' ? parsed.avoidTolls : intent.avoidTolls,
            avoidHighways: typeof parsed.avoidHighways === 'boolean' ? parsed.avoidHighways : intent.avoidHighways,
            departureTime: /^\d{1,2}:\d{2}$/.test(parsed.departureTime || '')
              ? parsed.departureTime
              : intent.departureTime,
            specialRequirements: Array.isArray(parsed.specialRequirements)
              ? parsed.specialRequirements.filter(Boolean)
              : intent.specialRequirements,
            summary: typeof parsed.summary === 'string' ? parsed.summary : '',
          }
          aiEngine = 'openai'
        }
      }
    } catch (err) {
      console.warn(`[TripTrail RouteEngine] OpenAI parsing fallback to NLP: ${err.message}`)
    }
  }

  // Apply explicit user overrides from the Customize & Regenerate panel
  if (overrides && typeof overrides === 'object') {
    if (typeof overrides.origin === 'string' && overrides.origin.trim()) intent.origin = overrides.origin.trim()
    if (typeof overrides.destination === 'string' && overrides.destination.trim()) intent.destination = overrides.destination.trim()
    if (Array.isArray(overrides.intermediateDestinations)) {
      intent.intermediateDestinations = overrides.intermediateDestinations.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    }
    if (['car', 'ev', 'hybrid', 'bike'].includes(overrides.vehicleType)) {
      intent.vehicleType = overrides.vehicleType
      if (overrides.vehicleType === 'ev' && overrides.needsCharging === undefined) intent.needsCharging = true
    }
    if (typeof overrides.needsCharging === 'boolean') intent.needsCharging = overrides.needsCharging
    if (typeof overrides.needsFuel === 'boolean') intent.needsFuel = overrides.needsFuel
    if (typeof overrides.needsHotels === 'boolean') intent.needsHotels = overrides.needsHotels
    if (['affordable', 'balanced', 'boutique', 'luxury'].includes(overrides.hotelPreference)) {
      intent.hotelPreference = overrides.hotelPreference
    }
    if (typeof overrides.needsFood === 'boolean') intent.needsFood = overrides.needsFood
    if (typeof overrides.needsRestStops === 'boolean') intent.needsRestStops = overrides.needsRestStops
    if (typeof overrides.scenicRoute === 'boolean') intent.scenicRoute = overrides.scenicRoute
    if (typeof overrides.avoidTolls === 'boolean') intent.avoidTolls = overrides.avoidTolls
    if (typeof overrides.avoidHighways === 'boolean') intent.avoidHighways = overrides.avoidHighways
    if (typeof overrides.departureTime === 'string' && /^\d{1,2}:\d{2}$/.test(overrides.departureTime)) {
      intent.departureTime = overrides.departureTime
    }
    if (Array.isArray(overrides.scenicKeywords)) {
      intent.scenicKeywords = overrides.scenicKeywords.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    }
  }

  // If user didn't explicitly ask for fuel or charging, default appropriately only if helpful
  if (intent.vehicleType === 'ev' && overrides?.needsCharging === undefined && !intent.needsCharging) {
    intent.needsCharging = true
  }

  if (!intent.summary) {
    const parts = []
    if (intent.scenicKeywords.length) parts.push(intent.scenicKeywords.join(', '))
    else if (intent.scenicRoute) parts.push('scenic stops')
    if (intent.needsCharging) parts.push('EV charging')
    if (intent.needsFuel) parts.push('fuel stops')
    if (intent.needsHotels) parts.push(`${intent.hotelPreference} stays`)
    if (intent.needsFood) parts.push(intent.foodPreferences.includes('cafe') ? 'cafes & dining' : 'local dining')
    if (intent.needsRestStops) parts.push('rest stops')
    intent.summary = parts.length
      ? `${intent.origin} to ${intent.destination} curated with ${parts.join(', ')}.`
      : `Direct driving route from ${intent.origin} to ${intent.destination}.`
  }

  return { intent, aiEngine }
}

// ── Google Maps Primary Provider (Routes API v2 + Places API New) ─

function mapGooglePriceLevel(level) {
  const map = {
    PRICE_LEVEL_FREE: 'Free',
    PRICE_LEVEL_INEXPENSIVE: '$ · Budget',
    PRICE_LEVEL_MODERATE: '$$ · Moderate',
    PRICE_LEVEL_EXPENSIVE: '$$$ · Upscale',
    PRICE_LEVEL_VERY_EXPENSIVE: '$$$$ · Luxury',
  }
  return map[level] || ''
}

async function googleGeocodePlace(queryText, apiKey) {
  const res = await fetchWithTimeout(
    'https://places.googleapis.com/v1/places:searchText',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({
        textQuery: queryText,
        maxResultCount: 1,
      }),
    },
    10000
  )
  if (!res.ok) throw new Error(`Google Places geocode failed (${res.status}): ${await res.text()}`)
  const data = await res.json()
  const p = data.places?.[0]
  if (!p?.location) throw new Error(`Could not locate "${queryText}" via Google Places.`)
  return {
    placeId: p.id || '',
    name: p.displayName?.text || queryText,
    address: p.formattedAddress || queryText,
    lat: p.location.latitude,
    lng: p.location.longitude,
  }
}

async function googleComputeRoutes(origin, destination, intermediates, intent, apiKey) {
  const travelMode = intent.vehicleType === 'bike' ? 'TWO_WHEELER' : 'DRIVE'
  const body = {
    origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
    destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
    intermediates: intermediates.map((w) => ({
      location: { latLng: { latitude: w.lat, longitude: w.lng } },
    })),
    travelMode,
    routingPreference: travelMode === 'DRIVE' ? 'TRAFFIC_AWARE' : undefined,
    routeModifiers: {
      avoidTolls: Boolean(intent.avoidTolls),
      avoidHighways: Boolean(intent.avoidHighways),
    },
    polylineEncoding: 'ENCODED_POLYLINE',
    computeAlternativeRoutes: false,
  }

  const res = await fetchWithTimeout(
    'https://routes.googleapis.com/directions/v2:computeRoutes',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.description,routes.warnings,routes.legs.distanceMeters,routes.legs.duration,routes.legs.startLocation,routes.legs.endLocation',
      },
      body: JSON.stringify(body),
    },
    12000
  )
  if (!res.ok) throw new Error(`Google Routes API error (${res.status}): ${await res.text()}`)
  const data = await res.json()
  const route = data.routes?.[0]
  if (!route) throw new Error('Google Routes API returned no driving route for these locations.')
  return route
}

async function googleSearchPlacesCategory(textQuery, category, label, center, radiusMeters, apiKey, maxResultCount = 6, encodedPolyline = '') {
  const payload = {
    textQuery,
    maxResultCount,
    locationBias: {
      circle: {
        center: { latitude: center.lat, longitude: center.lng },
        radius: Math.min(50000, Math.max(5000, radiusMeters)),
      },
    },
  }
  if (encodedPolyline) {
    payload.searchAlongRouteParameters = { polyline: { encodedPolyline } }
  }
  const res = await fetchWithTimeout(
    'https://places.googleapis.com/v1/places:searchText',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours.openNow,places.googleMapsUri,places.primaryTypeDisplayName',
      },
      body: JSON.stringify(payload),
    },
    10000
  )
  if (!res.ok) return []
  const data = await res.json()
  return (data.places || [])
    .filter((p) => p.location && p.displayName?.text)
    .map((p) => ({
      id: p.id || `${category}-${p.location.latitude}-${p.location.longitude}`,
      placeId: p.id || '',
      name: p.displayName.text,
      category,
      categoryLabel: label,
      address: p.formattedAddress || '',
      lat: p.location.latitude,
      lng: p.location.longitude,
      rating: typeof p.rating === 'number' ? p.rating : null,
      userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
      priceLevel: mapGooglePriceLevel(p.priceLevel),
      openNow: typeof p.currentOpeningHours?.openNow === 'boolean' ? p.currentOpeningHours.openNow : null,
      details: p.primaryTypeDisplayName?.text || label,
      sourceUrl: p.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${p.location.latitude},${p.location.longitude}`,
      whyRecommended: label,
      includedInRoute: false,
    }))
}

async function planWithGoogle(intent, aiEngine, apiKey) {
  const originGeo = await googleGeocodePlace(intent.origin, apiKey)
  const destGeo = await googleGeocodePlace(intent.destination, apiKey)
  const explicitMids = []
  for (const midName of intent.intermediateDestinations) {
    try {
      const m = await googleGeocodePlace(midName, apiKey)
      explicitMids.push({
        id: m.placeId || `wp-${m.lat}-${m.lng}`,
        placeId: m.placeId,
        name: m.name,
        category: 'waypoint',
        categoryLabel: 'Planned Stop',
        address: m.address,
        lat: m.lat,
        lng: m.lng,
        details: 'Requested intermediate destination',
        whyRecommended: 'Requested stop on your itinerary',
        sourceUrl: `https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}`,
        includedInRoute: true,
      })
    } catch {
      // skip unresolvable explicit mid without crashing whole route
    }
  }

  // Initial route pass to obtain true driving corridor polyline
  const initialRoute = await googleComputeRoutes(originGeo, destGeo, explicitMids, intent, apiKey)
  const initialPolyline = initialRoute.polyline?.encodedPolyline || ''
  const initialPoints = decodePolyline(initialPolyline)
  const totalKm = (initialRoute.distanceMeters || 0) / 1000
  const searchRadius = Math.min(45000, Math.max(12000, totalKm * 180))
  const midPoint = initialPoints[Math.floor(initialPoints.length / 2)] || {
    lat: (originGeo.lat + destGeo.lat) / 2,
    lng: (originGeo.lng + destGeo.lng) / 2,
  }
  const nearDest = initialPoints[Math.floor(initialPoints.length * 0.85)] || destGeo

  // Discover real POIs along the corridor according to user intent
  const discoveryTasks = []
  if (intent.needsCharging) {
    discoveryTasks.push(
      googleSearchPlacesCategory(
        'EV charging station',
        'charging',
        'EV Charging Station',
        midPoint,
        searchRadius,
        apiKey,
        6,
        initialPolyline
      )
    )
  }
  if (intent.needsFuel) {
    discoveryTasks.push(
      googleSearchPlacesCategory(
        'petrol fuel station',
        'fuel',
        'Fuel Station',
        midPoint,
        searchRadius,
        apiKey,
        5,
        initialPolyline
      )
    )
  }
  if (intent.scenicKeywords.length) {
    for (const kw of intent.scenicKeywords.slice(0, 2)) {
      discoveryTasks.push(
        googleSearchPlacesCategory(
          `${kw} near ${intent.destination}`,
          'scenic',
          kw.charAt(0).toUpperCase() + kw.slice(1),
          nearDest,
          Math.min(45000, Math.max(18000, searchRadius)),
          apiKey,
          5,
          ''
        )
      )
    }
  } else if (intent.scenicRoute) {
    discoveryTasks.push(
      googleSearchPlacesCategory(
        'scenic viewpoint tourist attraction',
        'scenic',
        'Scenic Highlight',
        midPoint,
        searchRadius,
        apiKey,
        5,
        initialPolyline
      )
    )
  }
  if (intent.needsHotels) {
    const hotelQuery =
      intent.hotelPreference === 'affordable'
        ? `affordable budget hotel homestay in ${intent.destination}`
        : intent.hotelPreference === 'luxury'
          ? `luxury resort boutique hotel in ${intent.destination}`
          : intent.hotelPreference === 'boutique'
            ? `boutique homestay estate stay in ${intent.destination}`
            : `hotel stay in ${intent.destination}`
    discoveryTasks.push(
      googleSearchPlacesCategory(
        hotelQuery,
        'hotel',
        `${intent.hotelPreference.charAt(0).toUpperCase() + intent.hotelPreference.slice(1)} Stay`,
        destGeo,
        25000,
        apiKey,
        6,
        ''
      )
    )
  }
  if (intent.needsFood) {
    const foodQuery = intent.foodPreferences.includes('cafe')
      ? 'best cafe coffee restaurant'
      : 'best local restaurant dining'
    discoveryTasks.push(
      googleSearchPlacesCategory(
        foodQuery,
        intent.foodPreferences.includes('cafe') ? 'cafe' : 'restaurant',
        intent.foodPreferences.includes('cafe') ? 'Cafe & Eatery' : 'Restaurant',
        midPoint,
        searchRadius,
        apiKey,
        6,
        initialPolyline
      )
    )
  }
  if (intent.needsRestStops) {
    discoveryTasks.push(
      googleSearchPlacesCategory(
        'highway rest stop plaza',
        'rest_stop',
        'Rest Stop',
        midPoint,
        searchRadius,
        apiKey,
        4,
        initialPolyline
      )
    )
  }

  const discoveryResults = await Promise.allSettled(discoveryTasks)
  const allDiscovered = deduplicatePlaces(
    discoveryResults.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  )

  // Score & annotate distance from initial polyline, pick best stops for the actual route
  const enrichedDiscovered = allDiscovered
    .map((p) => {
      const proj = projectAlongPolyline(p, initialPoints)
      return { ...p, _projIdx: proj.index, _projRatio: proj.ratio, _corridorDistKm: proj.distKm }
    })
    .filter((p) => p._corridorDistKm < Math.max(25, totalKm * 0.25))

  const chosenStops = selectStopsForRoute(enrichedDiscovered, explicitMids, intent, initialPoints)
  const orderedMids = [...explicitMids, ...chosenStops]
    .map((p) => ({ ...p, _projIdx: projectAlongPolyline(p, initialPoints).index }))
    .sort((a, b) => a._projIdx - b._projIdx)
    .slice(0, 6)

  // Final authoritative route recomputation with the chosen intermediate waypoints
  const finalRoute = await googleComputeRoutes(originGeo, destGeo, orderedMids, intent, apiKey)
  const finalPolyline = finalRoute.polyline?.encodedPolyline || initialPolyline
  const finalPoints = decodePolyline(finalPolyline)

  const orderedWaypoints = [
    {
      id: originGeo.placeId || 'origin',
      name: originGeo.name,
      category: 'origin',
      categoryLabel: 'Starting Point',
      address: originGeo.address,
      lat: originGeo.lat,
      lng: originGeo.lng,
      details: `Departing at ${intent.departureTime}`,
      whyRecommended: 'Your journey starting point',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${originGeo.lat},${originGeo.lng}`,
      includedInRoute: true,
    },
    ...orderedMids.map(({ _projIdx, _projRatio, _corridorDistKm, ...clean }) => ({
      ...clean,
      includedInRoute: true,
    })),
    {
      id: destGeo.placeId || 'destination',
      name: destGeo.name,
      category: 'destination',
      categoryLabel: 'Destination',
      address: destGeo.address,
      lat: destGeo.lat,
      lng: destGeo.lng,
      details: 'Final destination',
      whyRecommended: 'Your journey destination',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${destGeo.lat},${destGeo.lng}`,
      includedInRoute: true,
    },
  ]

  // Map legs accurately from Google Routes API response
  const apiLegs = finalRoute.legs || []
  let cumulativeSec = 0
  let totalMeters = 0
  const legs = []

  orderedWaypoints[0].order = 1
  orderedWaypoints[0].eta = formatArrivalClock(intent.departureTime, 0)
  orderedWaypoints[0].distanceFromPrev = 'Start'
  orderedWaypoints[0].durationFromPrev = '0 min'
  orderedWaypoints[0].distanceFromPrevMeters = 0
  orderedWaypoints[0].durationFromPrevSeconds = 0

  for (let i = 0; i < orderedWaypoints.length - 1; i++) {
    const leg = apiLegs[i]
    const legMeters = leg?.distanceMeters || 0
    const legSec = parseGoogleDuration(leg?.duration)
    const depEta = formatArrivalClock(intent.departureTime, cumulativeSec)
    cumulativeSec += legSec
    totalMeters += legMeters
    const arrEta = formatArrivalClock(intent.departureTime, cumulativeSec)

    orderedWaypoints[i + 1].order = i + 2
    orderedWaypoints[i + 1].eta = arrEta
    orderedWaypoints[i + 1].distanceFromPrev = formatDistance(legMeters)
    orderedWaypoints[i + 1].durationFromPrev = formatDuration(legSec)
    orderedWaypoints[i + 1].distanceFromPrevMeters = legMeters
    orderedWaypoints[i + 1].durationFromPrevSeconds = legSec

    legs.push({
      index: i + 1,
      fromName: orderedWaypoints[i].name,
      toName: orderedWaypoints[i + 1].name,
      fromCategory: orderedWaypoints[i].category,
      toCategory: orderedWaypoints[i + 1].category,
      distanceMeters: legMeters,
      durationSeconds: legSec,
      distance: formatDistance(legMeters),
      duration: formatDuration(legSec),
      departureEta: depEta,
      arrivalEta: arrEta,
    })
  }

  const chosenIds = new Set(orderedWaypoints.map((w) => w.id))
  const recommendedPlaces = enrichedDiscovered
    .filter((p) => !chosenIds.has(p.id))
    .sort((a, b) => a._projIdx - b._projIdx)
    .slice(0, 18)
    .map(({ _projIdx, _projRatio, _corridorDistKm, ...clean }) => ({
      ...clean,
      includedInRoute: false,
      distanceFromRouteKm: Number(_corridorDistKm.toFixed(1)),
    }))

  const routeTotalMeters = finalRoute.distanceMeters || totalMeters
  const routeTotalSec = parseGoogleDuration(finalRoute.duration) || cumulativeSec

  return {
    mode: 'google',
    providerLabel: 'Google Routes & Places API',
    aiEngine,
    summary: intent.summary,
    routeDescription: finalRoute.description || '',
    warnings: finalRoute.warnings || [],
    intent,
    totalDistanceMeters: routeTotalMeters,
    totalDurationSeconds: routeTotalSec,
    distance: formatDistance(routeTotalMeters),
    duration: formatDuration(routeTotalSec),
    departureTime: intent.departureTime,
    encodedPolyline: finalPolyline,
    bounds: computeBounds(finalPoints.length ? finalPoints : orderedWaypoints),
    waypoints: orderedWaypoints,
    recommendedPlaces,
    legs,
    stops: orderedWaypoints.map((w) => w.name),
    mapsUrl: buildMapsUrl(orderedWaypoints),
  }
}

// ── Live OpenStreetMap / OSRM / Overpass Fallback Provider ────────

const OSM_HEADERS = {
  'User-Agent': 'TripTrail-App/1.0 (https://triptrail.app; route-curator)',
  Accept: 'application/json',
}

// Lightweight in-memory TTL cache to respect OpenStreetMap, Nominatim, Overpass & OSRM rate limits
const geoCache = new Map()
const GEO_CACHE_TTL_MS = 15 * 60 * 1000
const GEO_CACHE_MAX_ENTRIES = 250

function cacheGet(key) {
  const entry = geoCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    geoCache.delete(key)
    return null
  }
  return entry.value
}

function cacheSet(key, value, ttlMs = GEO_CACHE_TTL_MS) {
  if (geoCache.size >= GEO_CACHE_MAX_ENTRIES) {
    const oldestKey = geoCache.keys().next().value
    if (oldestKey) geoCache.delete(oldestKey)
  }
  geoCache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

function isValidLatLng(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  )
}

async function osmGeocodePlace(queryText, biasBounds = null) {
  const cacheKey = `geo:${queryText.trim().toLowerCase()}:${biasBounds ? `${biasBounds.west.toFixed(1)},${biasBounds.south.toFixed(1)}` : 'global'}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  const params = new URLSearchParams({
    q: queryText,
    format: 'json',
    limit: '3',
    addressdetails: '1',
  })
  if (biasBounds) {
    params.set('viewbox', `${biasBounds.west},${biasBounds.north},${biasBounds.east},${biasBounds.south}`)
    params.set('bounded', '0')
  }
  const res = await fetchWithTimeout(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    { headers: OSM_HEADERS },
    10000
  )
  if (!res.ok) throw new Error(`Geocoding service unavailable (${res.status}).`)
  const data = await res.json()
  if (!Array.isArray(data) || !data.length) {
    throw new Error(`Could not find location "${queryText}". Try a more specific city or landmark name.`)
  }
  const top = data[0]
  const lat = parseFloat(top.lat)
  const lng = parseFloat(top.lon)
  if (!isValidLatLng(lat, lng)) {
    throw new Error(`Geocoding returned invalid coordinates for "${queryText}".`)
  }
  const result = {
    placeId: `osm-${top.osm_type}-${top.osm_id}`,
    name: top.name || queryText,
    address: top.display_name || queryText,
    lat,
    lng,
  }
  cacheSet(cacheKey, result, 60 * 60 * 1000) // cache city geocodes for 1 hr
  return result
}

async function osrmComputeRoute(coords) {
  const cleanCoords = coords.filter((c) => isValidLatLng(c.lat, c.lng))
  if (cleanCoords.length < 2) {
    throw new Error('At least two valid geographical coordinates are required for routing.')
  }
  const coordStr = cleanCoords.map((c) => `${c.lng.toFixed(6)},${c.lat.toFixed(6)}`).join(';')
  const cacheKey = `osrm:${coordStr}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=polyline&steps=false`
  let lastErr = null
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { headers: OSM_HEADERS }, 12000)
      if (!res.ok) throw new Error(`Driving routing service unavailable (${res.status}).`)
      const data = await res.json()
      if (data.code !== 'Ok' || !data.routes?.length || !data.routes[0].geometry) {
        throw new Error('No drivable road route found between these locations.')
      }
      const route = data.routes[0]
      cacheSet(cacheKey, route)
      return route
    } catch (err) {
      lastErr = err
      if (attempt === 0) await new Promise((r) => setTimeout(r, 550))
    }
  }
  throw lastErr || new Error('Driving routing service unavailable.')
}

async function overpassQuery(ql) {
  const cacheKey = `ov:${ql}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const res = await fetchWithTimeout(
        mirror,
        {
          method: 'POST',
          headers: {
            ...OSM_HEADERS,
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: `data=${encodeURIComponent(ql)}`,
        },
        9000
      )
      if (!res.ok) continue
      const data = await res.json()
      if (Array.isArray(data.elements)) {
        cacheSet(cacheKey, data.elements)
        return data.elements
      }
    } catch {
      // try next mirror
    }
  }
  return []
}

async function nominatimSearchAround(term, category, label, points, limit = 5) {
  const results = []
  const b = computeBounds(points)
  const padLat = Math.max(0.08, (b.north - b.south) * 0.15)
  const padLng = Math.max(0.08, (b.east - b.west) * 0.15)
  const viewbox = `${(b.west - padLng).toFixed(4)},${(b.north + padLat).toFixed(4)},${(b.east + padLng).toFixed(4)},${(b.south - padLat).toFixed(4)}`
  const cacheKey = `nom:${category}:${term.toLowerCase()}:${viewbox}:${limit}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  try {
    const params = new URLSearchParams({
      q: term,
      format: 'json',
      limit: String(limit),
      viewbox,
      bounded: '1',
      addressdetails: '1',
    })
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { headers: OSM_HEADERS },
      8000
    )
    if (res.ok) {
      const items = await res.json()
      for (const it of items || []) {
        const name = it.name || it.display_name?.split(',')[0]
        const lat = parseFloat(it.lat)
        const lng = parseFloat(it.lon)
        if (!name || !isValidLatLng(lat, lng)) continue
        results.push({
          id: `nom-${category}-${it.osm_id}`,
          placeId: `osm-${it.osm_type}-${it.osm_id}`,
          name,
          category,
          categoryLabel: label,
          address: it.display_name || '',
          lat,
          lng,
          rating: null,
          userRatingCount: null,
          priceLevel: '',
          openNow: null,
          details: [it.type?.replace(/_/g, ' '), it.address?.county || it.address?.city || it.address?.state]
            .filter(Boolean)
            .join(' · '),
          sourceUrl: `https://www.openstreetmap.org/${it.osm_type}/${it.osm_id}`,
          whyRecommended: label,
          includedInRoute: false,
        })
      }
      cacheSet(cacheKey, results)
    }
  } catch {
    // ignore individual term lookup failure
  }
  return results
}

function classifyOverpassElement(el, intent) {
  const t = el.tags || {}
  const lat = el.lat ?? el.center?.lat
  const lng = el.lon ?? el.center?.lon
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null

  const name = t.name || t['name:en'] || (t.amenity === 'charging_station' && (t.operator || t.brand) ? `${t.operator || t.brand} EV Charger` : '') || (t.amenity === 'fuel' && (t.brand || t.operator) ? `${t.brand || t.operator} Fuel Station` : '')
  if (!name) return null

  const addressParts = [t['addr:street'], t['addr:city'] || t['addr:town'] || t['addr:village'], t['addr:state']].filter(Boolean)
  const address = addressParts.join(', ') || t.operator || ''

  if (t.amenity === 'charging_station') {
    const cap = t.capacity ? `${t.capacity} chargers` : ''
    const op = t.operator || ''
    const socket = [t['socket:type2'] ? 'Type 2' : '', t['socket:type2_combo'] ? 'CCS2' : ''].filter(Boolean).join('/')
    return {
      id: `ov-ev-${el.id}`,
      placeId: `osm-ev-${el.id}`,
      name,
      category: 'charging',
      categoryLabel: 'EV Charging Station',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: t.fee === 'no' ? 'Free' : '',
      openNow: null,
      details: [op, cap, socket].filter(Boolean).join(' · ') || 'EV Charging Point',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'EV charging stop along your corridor',
      includedInRoute: false,
    }
  }

  if (t.amenity === 'fuel') {
    return {
      id: `ov-fuel-${el.id}`,
      placeId: `osm-fuel-${el.id}`,
      name,
      category: 'fuel',
      categoryLabel: 'Fuel Station',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: '',
      openNow: null,
      details: [t.brand || t.operator, t.opening_hours].filter(Boolean).join(' · ') || 'Fuel & Refueling',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'Fuel stop along your driving route',
      includedInRoute: false,
    }
  }

  if (['hotel', 'guest_house', 'resort', 'hostel', 'motel'].includes(t.tourism)) {
    const isBudgetType = ['hostel', 'guest_house', 'motel'].includes(t.tourism)
    const stars = t.stars ? `${t.stars}★` : ''
    const priceHint = isBudgetType
      ? '$ · Budget-friendly'
      : t.tourism === 'resort' || (t.stars && parseInt(t.stars, 10) >= 4)
        ? '$$$ · Resort / Upscale'
        : '$$ · Hotel'
    return {
      id: `ov-hotel-${el.id}`,
      placeId: `osm-hotel-${el.id}`,
      name,
      category: 'hotel',
      categoryLabel:
        intent.hotelPreference === 'affordable' && isBudgetType
          ? 'Affordable Stay'
          : t.tourism === 'guest_house'
            ? 'Homestay / Guesthouse'
            : t.tourism === 'resort'
              ? 'Resort'
              : 'Hotel',
      address,
      lat,
      lng,
      rating: t.stars ? parseFloat(t.stars) : null,
      userRatingCount: null,
      priceLevel: priceHint,
      openNow: null,
      details: [t.tourism.replace('_', ' '), stars, t.phone].filter(Boolean).join(' · '),
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended:
        intent.hotelPreference === 'affordable'
          ? 'Budget-oriented stay option near destination'
          : 'Accommodation along your route',
      includedInRoute: false,
    }
  }

  if (t.amenity === 'cafe') {
    return {
      id: `ov-cafe-${el.id}`,
      placeId: `osm-cafe-${el.id}`,
      name,
      category: 'cafe',
      categoryLabel: 'Cafe',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: '',
      openNow: null,
      details: [t.cuisine?.replace(/;/g, ', '), t.opening_hours].filter(Boolean).join(' · ') || 'Coffee & Cafe Stop',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'Cafe stop along your route',
      includedInRoute: false,
    }
  }

  if (t.amenity === 'restaurant') {
    return {
      id: `ov-rest-${el.id}`,
      placeId: `osm-rest-${el.id}`,
      name,
      category: 'restaurant',
      categoryLabel: 'Restaurant',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: '',
      openNow: null,
      details: [t.cuisine?.replace(/;/g, ', '), t.diet_vegetarian === 'yes' ? 'Vegetarian' : '', t.opening_hours]
        .filter(Boolean)
        .join(' · ') || 'Local Dining Stop',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'Dining stop along your route',
      includedInRoute: false,
    }
  }

  if (t.highway === 'rest_area' || t.highway === 'services') {
    return {
      id: `ov-restarea-${el.id}`,
      placeId: `osm-restarea-${el.id}`,
      name,
      category: 'rest_stop',
      categoryLabel: 'Rest Stop',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: '',
      openNow: null,
      details: 'Highway rest area & break stop',
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'Rest stop for a break',
      includedInRoute: false,
    }
  }

  if (['viewpoint', 'attraction', 'picnic_site'].includes(t.tourism) || t.historic || t.natural === 'waterfall' || t.natural === 'beach') {
    const kind = t.natural || t.historic || t.tourism || 'attraction'
    return {
      id: `ov-scenic-${el.id}`,
      placeId: `osm-scenic-${el.id}`,
      name,
      category: 'scenic',
      categoryLabel: 'Scenic Highlight',
      address,
      lat,
      lng,
      rating: null,
      userRatingCount: null,
      priceLevel: '',
      openNow: null,
      details: kind.replace(/_/g, ' '),
      sourceUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      whyRecommended: 'Scenic point along your route',
      includedInRoute: false,
    }
  }

  return null
}

async function discoverOsmPois(intent, polylinePoints, destGeo) {
  const samplePts = sampleRoutePoints(polylinePoints, 3)
  const radiusM = Math.min(22000, Math.max(8000, Math.round(haversineKm(polylinePoints[0].lat, polylinePoints[0].lng, destGeo.lat, destGeo.lng) * 90)))

  const clauses = []
  for (const pt of samplePts) {
    const lat = pt.lat.toFixed(4)
    const lng = pt.lng.toFixed(4)
    if (intent.needsCharging) {
      clauses.push(`nwr["amenity"="charging_station"](around:${radiusM},${lat},${lng});`)
    }
    if (intent.needsFuel) {
      clauses.push(`nwr["amenity"="fuel"](around:${radiusM},${lat},${lng});`)
    }
    if (intent.needsFood) {
      clauses.push(`nwr["amenity"="restaurant"]["name"](around:${Math.min(10000, radiusM)},${lat},${lng});`)
      if (intent.foodPreferences.includes('cafe') || intent.scenicKeywords.some((k) => /coffee|tea/i.test(k))) {
        clauses.push(`nwr["amenity"="cafe"]["name"](around:${Math.min(12000, radiusM)},${lat},${lng});`)
      }
    }
    if (intent.needsRestStops) {
      clauses.push(`nwr["highway"~"rest_area|services"]["name"](around:${radiusM},${lat},${lng});`)
    }
    if (intent.scenicRoute && !intent.scenicKeywords.length) {
      clauses.push(`nwr["tourism"~"viewpoint|attraction"]["name"](around:${Math.min(16000, radiusM)},${lat},${lng});`)
    }
  }

  if (intent.needsHotels) {
    const hotelFilter =
      intent.hotelPreference === 'affordable'
        ? 'hostel|guest_house|hotel|motel'
        : intent.hotelPreference === 'luxury'
          ? 'resort|hotel'
          : 'hotel|guest_house|resort'
    clauses.push(`nwr["tourism"~"${hotelFilter}"]["name"](around:15000,${destGeo.lat.toFixed(4)},${destGeo.lng.toFixed(4)});`)
  }

  const tasks = []

  if (clauses.length) {
    const ql = `[out:json][timeout:10];(${clauses.join('')});out center 80;`
    tasks.push(
      overpassQuery(ql).then((els) =>
        els.map((el) => classifyOverpassElement(el, intent)).filter(Boolean)
      )
    )
  }

  // Always run direct Nominatim searches for explicit scenic keywords (e.g. "coffee plantation", "waterfall", "beach")
  for (const kw of intent.scenicKeywords.slice(0, 3)) {
    tasks.push(nominatimSearchAround(`${kw} ${intent.destination}`, 'scenic', kw.charAt(0).toUpperCase() + kw.slice(1), polylinePoints, 5))
    tasks.push(nominatimSearchAround(kw, 'scenic', kw.charAt(0).toUpperCase() + kw.slice(1), samplePts, 4))
  }

  // Direct Nominatim searches for EV chargers & destination hotels so results remain rich even if Overpass throttles
  if (intent.needsCharging) {
    tasks.push(nominatimSearchAround('EV charging station', 'charging', 'EV Charging Station', polylinePoints, 6))
    tasks.push(nominatimSearchAround(`EV charging ${intent.destination}`, 'charging', 'EV Charging Station', polylinePoints, 4))
  }
  if (intent.needsHotels) {
    const stayLabel = intent.hotelPreference === 'affordable' ? 'Affordable Stay' : 'Hotel / Stay'
    const stayTerm = intent.hotelPreference === 'affordable' ? `homestay guest house ${intent.destination}` : `hotel ${intent.destination}`
    tasks.push(nominatimSearchAround(stayTerm, 'hotel', stayLabel, [destGeo, ...samplePts.slice(-1)], 6))
  }

  // Targeted fallback Nominatim queries if Overpass returns empty for remaining requested categories
  const settled = await Promise.allSettled(tasks)
  let all = deduplicatePlaces(settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))

  const fallbackTasks = []
  if (intent.needsFuel && !all.some((p) => p.category === 'fuel')) {
    fallbackTasks.push(nominatimSearchAround('petrol pump', 'fuel', 'Fuel Station', polylinePoints, 5))
  }
  if (intent.needsFood && !all.some((p) => p.category === 'restaurant' || p.category === 'cafe')) {
    fallbackTasks.push(nominatimSearchAround('restaurant', 'restaurant', 'Restaurant', samplePts, 5))
  }
  if (intent.needsRestStops && !all.some((p) => p.category === 'rest_stop')) {
    fallbackTasks.push(nominatimSearchAround('highway rest area', 'rest_stop', 'Rest Stop', polylinePoints, 4))
  }
  if (intent.scenicRoute && !all.some((p) => p.category === 'scenic')) {
    fallbackTasks.push(nominatimSearchAround(`viewpoint ${intent.destination}`, 'scenic', 'Scenic Highlight', polylinePoints, 5))
  }

  if (fallbackTasks.length) {
    const extra = await Promise.allSettled(fallbackTasks)
    all = deduplicatePlaces([...all, ...extra.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))])
  }

  return all
}

function selectStopsForRoute(enrichedDiscovered, explicitMids, intent, polylinePoints) {
  const chosen = []
  const isNearExisting = (cand, minKm = 8) =>
    [...explicitMids, ...chosen].some((x) => haversineKm(cand.lat, cand.lng, x.lat, x.lng) < minKm)

  const rankPlace = (a, b) => {
    // Prefer closer to route corridor and higher rating
    const scoreA = (a.rating || 3.5) * 2 - a._corridorDistKm * 0.25
    const scoreB = (b.rating || 3.5) * 2 - b._corridorDistKm * 0.25
    return scoreB - scoreA
  }

  const pickBestInBand = (items, minRatio, maxRatio, minGapKm = 8) => {
    const candidates = items
      .filter((p) => p._projRatio >= minRatio && p._projRatio <= maxRatio && !isNearExisting(p, minGapKm))
      .sort(rankPlace)
    return candidates[0] || null
  }

  // 1. Scenic stop(s) requested by user
  const scenicItems = enrichedDiscovered.filter((p) => p.category === 'scenic')
  if (scenicItems.length) {
    const s1 = pickBestInBand(scenicItems, 0.25, 0.96, 6)
    if (s1) chosen.push(s1)
    if (intent.scenicKeywords.length >= 2 || scenicItems.length >= 4) {
      const s2 = pickBestInBand(scenicItems, 0.15, 0.95, 12)
      if (s2) chosen.push(s2)
    }
  }

  // 2. EV charging station(s) around mid-corridor (smart spacing)
  const evItems = enrichedDiscovered.filter((p) => p.category === 'charging')
  if (intent.needsCharging && evItems.length) {
    const ev1 = pickBestInBand(evItems, 0.28, 0.72, 10) || pickBestInBand(evItems, 0.15, 0.88, 6)
    if (ev1) chosen.push(ev1)
    const routeLenKm = polylinePoints.length >= 2
      ? haversineKm(polylinePoints[0].lat, polylinePoints[0].lng, polylinePoints[polylinePoints.length - 1].lat, polylinePoints[polylinePoints.length - 1].lng)
      : 0
    if (routeLenKm > 180) {
      const ev2 = pickBestInBand(evItems, 0.62, 0.9, 45)
      if (ev2) chosen.push(ev2)
    }
  }

  // 3. Fuel stop if requested
  const fuelItems = enrichedDiscovered.filter((p) => p.category === 'fuel')
  if (intent.needsFuel && fuelItems.length) {
    const f1 = pickBestInBand(fuelItems, 0.3, 0.75, 10) || pickBestInBand(fuelItems, 0.15, 0.9, 6)
    if (f1) chosen.push(f1)
  }

  // 4. Food / cafe stop around mid-journey
  const foodItems = enrichedDiscovered.filter((p) => p.category === 'restaurant' || p.category === 'cafe')
  if (intent.needsFood && foodItems.length) {
    const food1 = pickBestInBand(foodItems, 0.28, 0.72, 6) || pickBestInBand(foodItems, 0.15, 0.9, 5)
    if (food1) chosen.push(food1)
  }

  // 5. Rest stop if requested
  const restItems = enrichedDiscovered.filter((p) => p.category === 'rest_stop')
  if (intent.needsRestStops && restItems.length) {
    const r1 = pickBestInBand(restItems, 0.3, 0.75, 8)
    if (r1) chosen.push(r1)
  }

  // 6. Hotel / stay near destination if requested
  const hotelItems = enrichedDiscovered.filter((p) => p.category === 'hotel')
  if (intent.needsHotels && hotelItems.length) {
    const sortedHotels = hotelItems
      .filter((h) => !isNearExisting(h, 2))
      .sort((a, b) => {
        if (intent.hotelPreference === 'affordable') {
          const aBudget = String(a.priceLevel).includes('$ ·') || a.categoryLabel.includes('Affordable') || a.categoryLabel.includes('Homestay') ? 1 : 0
          const bBudget = String(b.priceLevel).includes('$ ·') || b.categoryLabel.includes('Affordable') || b.categoryLabel.includes('Homestay') ? 1 : 0
          if (aBudget !== bBudget) return bBudget - aBudget
        }
        return rankPlace(a, b)
      })
    if (sortedHotels[0]) chosen.push(sortedHotels[0])
  }

  // Keep total auto-inserted stops tidy (at most 5 so explicit + auto <= 6-7)
  return chosen.slice(0, Math.max(2, 6 - explicitMids.length))
}

async function planWithOsmLive(intent, aiEngine) {
  const originGeo = await osmGeocodePlace(intent.origin)
  const destGeo = await osmGeocodePlace(intent.destination)

  const explicitMids = []
  for (const midName of intent.intermediateDestinations) {
    try {
      const m = await osmGeocodePlace(midName)
      explicitMids.push({
        id: m.placeId,
        placeId: m.placeId,
        name: m.name,
        category: 'waypoint',
        categoryLabel: 'Planned Stop',
        address: m.address,
        lat: m.lat,
        lng: m.lng,
        details: 'Requested intermediate destination',
        whyRecommended: 'Requested stop on your itinerary',
        sourceUrl: `https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}`,
        includedInRoute: true,
      })
    } catch {
      // skip unresolvable explicit mid
    }
  }

  // Initial route pass
  const initialCoords = [originGeo, ...explicitMids, destGeo]
  const initialRoute = await osrmComputeRoute(initialCoords)
  const initialPoints = decodePolyline(initialRoute.geometry)
  const totalKm = (initialRoute.distance || 0) / 1000

  // Discover real POIs along the actual corridor
  const discovered = await discoverOsmPois(intent, initialPoints, destGeo)
  const enrichedDiscovered = discovered
    .map((p) => {
      const proj = projectAlongPolyline(p, initialPoints)
      return { ...p, _projIdx: proj.index, _projRatio: proj.ratio, _corridorDistKm: proj.distKm }
    })
    .filter((p) => p._corridorDistKm < Math.max(28, totalKm * 0.25))

  const chosenStops = selectStopsForRoute(enrichedDiscovered, explicitMids, intent, initialPoints)
  const orderedMids = [...explicitMids, ...chosenStops]
    .map((p) => ({ ...p, _projIdx: projectAlongPolyline(p, initialPoints).index }))
    .sort((a, b) => a._projIdx - b._projIdx)
    .slice(0, 6)

  // Recompute final driving route through all chosen waypoints for exact leg metrics
  let activeMids = orderedMids
  let finalRoute = initialRoute
  let routeRecomputeWarning = ''
  if (orderedMids.length > explicitMids.length) {
    try {
      finalRoute = await osrmComputeRoute([originGeo, ...orderedMids, destGeo])
    } catch (err) {
      // Never fake leg distances or polyline for stops that OSRM could not route through
      activeMids = explicitMids
      finalRoute = initialRoute
      routeRecomputeWarning = `Could not route through all suggested intermediate stops (${err.message}). Showing the verified road route and keeping discovered stops as nearby corridor markers.`
    }
  }

  const finalPoints = decodePolyline(finalRoute.geometry)
  const orderedWaypoints = [
    {
      id: originGeo.placeId,
      name: originGeo.name,
      category: 'origin',
      categoryLabel: 'Starting Point',
      address: originGeo.address,
      lat: originGeo.lat,
      lng: originGeo.lng,
      details: `Departing at ${intent.departureTime}`,
      whyRecommended: 'Your journey starting point',
      sourceUrl: `https://www.openstreetmap.org/?mlat=${originGeo.lat}&mlon=${originGeo.lng}#map=13/${originGeo.lat}/${originGeo.lng}`,
      includedInRoute: true,
    },
    ...activeMids.map(({ _projIdx, _projRatio, _corridorDistKm, ...clean }) => ({
      ...clean,
      includedInRoute: true,
    })),
    {
      id: destGeo.placeId,
      name: destGeo.name,
      category: 'destination',
      categoryLabel: 'Destination',
      address: destGeo.address,
      lat: destGeo.lat,
      lng: destGeo.lng,
      details: 'Final destination',
      whyRecommended: 'Your journey destination',
      sourceUrl: `https://www.openstreetmap.org/?mlat=${destGeo.lat}&mlon=${destGeo.lng}#map=13/${destGeo.lat}/${destGeo.lng}`,
      includedInRoute: true,
    },
  ]

  const apiLegs = finalRoute.legs || []
  let cumulativeSec = 0
  let totalMeters = 0
  const legs = []

  orderedWaypoints[0].order = 1
  orderedWaypoints[0].eta = formatArrivalClock(intent.departureTime, 0)
  orderedWaypoints[0].distanceFromPrev = 'Start'
  orderedWaypoints[0].durationFromPrev = '0 min'
  orderedWaypoints[0].distanceFromPrevMeters = 0
  orderedWaypoints[0].durationFromPrevSeconds = 0

  for (let i = 0; i < orderedWaypoints.length - 1; i++) {
    const leg = apiLegs[i]
    const legMeters = leg?.distance || 0
    const legSec = leg?.duration || 0
    const depEta = formatArrivalClock(intent.departureTime, cumulativeSec)
    cumulativeSec += legSec
    totalMeters += legMeters
    const arrEta = formatArrivalClock(intent.departureTime, cumulativeSec)

    orderedWaypoints[i + 1].order = i + 2
    orderedWaypoints[i + 1].eta = arrEta
    orderedWaypoints[i + 1].distanceFromPrev = formatDistance(legMeters)
    orderedWaypoints[i + 1].durationFromPrev = formatDuration(legSec)
    orderedWaypoints[i + 1].distanceFromPrevMeters = legMeters
    orderedWaypoints[i + 1].durationFromPrevSeconds = legSec

    legs.push({
      index: i + 1,
      fromName: orderedWaypoints[i].name,
      toName: orderedWaypoints[i + 1].name,
      fromCategory: orderedWaypoints[i].category,
      toCategory: orderedWaypoints[i + 1].category,
      distanceMeters: legMeters,
      durationSeconds: legSec,
      distance: formatDistance(legMeters),
      duration: formatDuration(legSec),
      departureEta: depEta,
      arrivalEta: arrEta,
    })
  }

  const chosenIds = new Set(orderedWaypoints.map((w) => w.id))
  const recommendedPlaces = enrichedDiscovered
    .filter((p) => !chosenIds.has(p.id))
    .sort((a, b) => a._projIdx - b._projIdx)
    .slice(0, 18)
    .map(({ _projIdx, _projRatio, _corridorDistKm, ...clean }) => ({
      ...clean,
      includedInRoute: false,
      distanceFromRouteKm: Number(_corridorDistKm.toFixed(1)),
    }))

  const routeTotalMeters = Math.round(finalRoute.distance || totalMeters)
  const routeTotalSec = Math.round(finalRoute.duration || cumulativeSec)

  return {
    mode: 'osm_live',
    providerLabel: 'OpenStreetMap & OSRM',
    aiEngine,
    notice:
      routeRecomputeWarning ||
      'Rendered with OpenStreetMap tiles, OSRM road routing, and live Overpass/Nominatim points of interest. No paid map API key required.',
    summary: intent.summary,
    routeDescription: '',
    warnings: routeRecomputeWarning ? [routeRecomputeWarning] : [],
    intent,
    totalDistanceMeters: routeTotalMeters,
    totalDurationSeconds: routeTotalSec,
    distance: formatDistance(routeTotalMeters),
    duration: formatDuration(routeTotalSec),
    departureTime: intent.departureTime,
    encodedPolyline: finalRoute.geometry,
    bounds: computeBounds(finalPoints.length ? finalPoints : orderedWaypoints),
    waypoints: orderedWaypoints,
    recommendedPlaces,
    legs,
    stops: orderedWaypoints.map((w) => w.name),
    mapsUrl: buildMapsUrl(orderedWaypoints),
  }
}

// ── Public Entry Point ────────────────────────────────────────────

export async function generateIntelligentRoute({ prompt, overrides = {}, userDefaults = {} }) {
  const cleanPrompt = String(prompt || '').trim()
  if (!cleanPrompt && !overrides?.origin && !overrides?.destination) {
    const err = new Error('Please describe where you want to go, including a starting point and destination.')
    err.status = 400
    throw err
  }

  const { intent, aiEngine } = await parseItineraryIntent(cleanPrompt, overrides, userDefaults)

  if (!intent.origin || !intent.destination) {
    const err = new Error(
      'Could not identify both a starting point and destination. Try phrasing like "From Bengaluru to Coorg, include coffee plantations and EV charging."'
    )
    err.status = 400
    throw err
  }

  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      return await planWithGoogle(intent, aiEngine, process.env.GOOGLE_MAPS_API_KEY)
    } catch (googleErr) {
      console.warn(`[TripTrail RouteEngine] Google API failed, attempting live OSM fallback: ${googleErr.message}`)
      const fallback = await planWithOsmLive(intent, aiEngine)
      fallback.notice = `Google Maps temporarily unavailable (${googleErr.message}). Showing live OpenStreetMap route instead.`
      return fallback
    }
  }

  return await planWithOsmLive(intent, aiEngine)
}
