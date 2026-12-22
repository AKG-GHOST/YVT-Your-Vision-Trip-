export type TravelStyle = 'editorial' | 'wanderer' | 'minimalist' | 'adventurer' | 'slow'
export type VehicleType = 'car' | 'ev' | 'hybrid' | 'bike'

export type User = {
  id: number
  name: string
  email: string
  travel_style?: TravelStyle
  home_base?: string
  bio?: string
  preferred_vehicle?: VehicleType
  created_at?: string
}

export type Trip = {
  id?: number
  user_id?: number
  title: string
  location: string
  start_date: string
  end_date: string
  note: string
  mood: 'sunny' | 'mist' | 'electric' | 'slow'
  status?: 'auto' | 'completed' | 'planned'
  photo_data?: string
  highlights?: string
  created_at?: string
}

export type StopCategory =
  | 'origin'
  | 'destination'
  | 'waypoint'
  | 'charging'
  | 'fuel'
  | 'hotel'
  | 'restaurant'
  | 'cafe'
  | 'scenic'
  | 'rest_stop'

export type RouteIntent = {
  origin: string
  destination: string
  intermediateDestinations: string[]
  scenicRoute: boolean
  scenicKeywords: string[]
  vehicleType: VehicleType
  needsCharging: boolean
  needsFuel: boolean
  needsHotels: boolean
  hotelPreference: 'affordable' | 'balanced' | 'boutique' | 'luxury'
  needsFood: boolean
  foodPreferences: string[]
  needsRestStops: boolean
  avoidTolls: boolean
  avoidHighways: boolean
  departureTime: string
  specialRequirements: string[]
  summary: string
}

export type RouteWaypoint = {
  id: string
  order?: number
  placeId?: string
  name: string
  category: StopCategory
  categoryLabel?: string
  address?: string
  lat: number
  lng: number
  rating?: number | null
  userRatingCount?: number | null
  priceLevel?: string
  openNow?: boolean | null
  eta?: string
  distanceFromPrev?: string
  durationFromPrev?: string
  distanceFromPrevMeters?: number
  durationFromPrevSeconds?: number
  distanceFromRouteKm?: number
  details?: string
  whyRecommended?: string
  sourceUrl?: string
  includedInRoute: boolean
}

export type RouteLeg = {
  index: number
  fromName: string
  toName: string
  fromCategory: StopCategory
  toCategory: StopCategory
  distanceMeters: number
  durationSeconds: number
  distance: string
  duration: string
  departureEta: string
  arrivalEta: string
}

export type RouteResult = {
  mode: 'google' | 'osm_live'
  providerLabel: string
  aiEngine: 'openai' | 'nlp'
  notice?: string
  summary: string
  routeDescription?: string
  warnings?: string[]
  intent: RouteIntent
  totalDistanceMeters: number
  totalDurationSeconds: number
  distance: string
  duration: string
  departureTime: string
  encodedPolyline: string
  bounds: {
    south: number
    west: number
    north: number
    east: number
  }
  waypoints: RouteWaypoint[]
  recommendedPlaces: RouteWaypoint[]
  legs: RouteLeg[]
  stops: string[]
  mapsUrl: string
}

export type SavedRoute = {
  id: number
  title: string
  prompt: string
  origin: string
  destination: string
  distance: string
  duration: string
  provider: string
  preferences: Partial<RouteIntent>
  route: RouteResult
  created_at?: string
}

export type ArchiveTheme = {
  id: TravelStyle
  label: string
  description: string
  paper: string
  card: string
  accent: string
  accentSoft: string
  secondary: string
  ink: string
  muted: string
  border: string
  coverBg: string
  coverPanel: string
  tagline: string
}

export type ArchiveTripEntry = {
  id?: number
  index: number
  title: string
  location: string
  start_date: string
  end_date: string
  dateDisplay: string
  monthYear: string
  durationDays: number | null
  mood: Trip['mood']
  moodLabel: string
  moodSwatch: string
  moodTint: string
  moodDeep: string
  note: string
  highlights: string[]
  caption: string
  status: 'completed' | 'ongoing' | 'planned'
  hasPhoto: boolean
  photo_data: string
  layoutVariant: 'polaroid-left' | 'editorial-split' | 'postcard-right' | 'magazine-band'
}

export type ArchiveModel = {
  generatedAt: string
  generatedDisplay: string
  user: {
    name: string
    email: string
    home_base: string
    bio: string
    travel_style: TravelStyle
    preferred_vehicle: VehicleType
  }
  theme: ArchiveTheme
  cover: {
    title: string
    subtitle: string
    yearSpan: string
    personalitySummary: string
  }
  stats: {
    completedCount: number
    ongoingCount: number
    plannedCount: number
    wishlistCount: number
    uniqueDestinationCount: number
    totalDaysTraveled: number
    dominantMood: Trip['mood'] | null
    dominantMoodLabel: string | null
    moodCounts: Record<Trip['mood'], number>
    photosCount: number
  }
  isEmptyArchive: boolean
  completedTrips: ArchiveTripEntry[]
  ongoingTrips: ArchiveTripEntry[]
  plannedTrips: ArchiveTripEntry[]
  wishlistItems: {
    id: string | number
    index: number
    title: string
    location: string
    season: string
    vibe: string
  }[]
  availableThemes: {
    id: TravelStyle
    label: string
    description: string
    accent: string
    paper: string
  }[]
}

export type Tab = 'home' | 'journeys' | 'saved' | 'profile'

export type WishlistItem = {
  id: string | number
  user_id?: number
  title: string
  location: string
  season: string
  vibe: string
  created_at?: string
}
