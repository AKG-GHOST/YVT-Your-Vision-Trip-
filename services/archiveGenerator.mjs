/**
 * TripTrail Personalized Visual Travel Archive Builder & PDF Generator
 *
 * Strictly grounded in actual user data:
 * - Clearly separates Completed Trips, Ongoing Trips, Planned Trips, and Wishlist Destinations.
 * - Never invents memories, dates, photographs, or destinations.
 * - Adapts typography, color palette, cover framing, and voice to the user's real profile & mood history.
 * - Produces crisp, print-ready A4 editorial collage PDFs via PDFKit.
 */

import PDFDocument from 'pdfkit'

export const ARCHIVE_THEMES = {
  editorial: {
    id: 'editorial',
    label: 'Editorial Sand',
    description: 'Warm linen paper, serif headlines & coral stamps',
    paper: '#FAF7F2',
    card: '#FFFFFF',
    accent: '#E8654A',
    accentSoft: '#FCEAE6',
    secondary: '#2D7DD2',
    ink: '#2B231D',
    muted: '#7B6B5B',
    border: '#E6DBD0',
    coverBg: '#EFE5DA',
    coverPanel: '#E2D3C2',
    fontDisplay: 'Times-Bold',
    fontDisplayItalic: 'Times-Italic',
    fontBody: 'Helvetica',
    fontBodyBold: 'Helvetica-Bold',
    fontMono: 'Courier',
    tagline: 'A curated anthology of miles & quiet moments',
  },
  wanderer: {
    id: 'wanderer',
    label: 'Sunlit Postcard',
    description: 'Terracotta accents, golden paper & postcard frames',
    paper: '#FCF8F0',
    card: '#FFFEFB',
    accent: '#C95A2E',
    accentSoft: '#F9E6DC',
    secondary: '#C99738',
    ink: '#2F2117',
    muted: '#81654E',
    border: '#E8D9C5',
    coverBg: '#F4E4CE',
    coverPanel: '#E7CFAF',
    fontDisplay: 'Times-Bold',
    fontDisplayItalic: 'Times-BoldItalic',
    fontBody: 'Times-Roman',
    fontBodyBold: 'Times-Bold',
    fontMono: 'Courier',
    tagline: 'Postcards, detours & horizon lines',
  },
  minimalist: {
    id: 'minimalist',
    label: 'Gallery Monograph',
    description: 'Porcelain white, slate ink & crisp architectural lines',
    paper: '#F7F8F9',
    card: '#FFFFFF',
    accent: '#2B4C6F',
    accentSoft: '#E6EEF5',
    secondary: '#5B7083',
    ink: '#1E242B',
    muted: '#647280',
    border: '#DCE2E8',
    coverBg: '#E9EEF2',
    coverPanel: '#D5DEE6',
    fontDisplay: 'Helvetica-Bold',
    fontDisplayItalic: 'Helvetica-Oblique',
    fontBody: 'Helvetica',
    fontBodyBold: 'Helvetica-Bold',
    fontMono: 'Courier',
    tagline: 'An uncluttered record of places visited',
  },
  adventurer: {
    id: 'adventurer',
    label: 'Field Notebook',
    description: 'Topographic forest green, warm parchment & amber',
    paper: '#F6F7F2',
    card: '#FFFFFF',
    accent: '#2E5E4E',
    accentSoft: '#E2ECE8',
    secondary: '#C87D2E',
    ink: '#1F2B24',
    muted: '#5D6E64',
    border: '#D6DDD4',
    coverBg: '#E1E8DF',
    coverPanel: '#CDD9CA',
    fontDisplay: 'Times-Bold',
    fontDisplayItalic: 'Times-Italic',
    fontBody: 'Helvetica',
    fontBodyBold: 'Helvetica-Bold',
    fontMono: 'Courier',
    tagline: 'Field notes from open roads & high passes',
  },
  slow: {
    id: 'slow',
    label: 'Botanical Diary',
    description: 'Soft sage, oat paper & calm unhurried pacing',
    paper: '#F7F8F5',
    card: '#FFFFFF',
    accent: '#4F7A5D',
    accentSoft: '#E5EFE8',
    secondary: '#B4886A',
    ink: '#263029',
    muted: '#66766B',
    border: '#DAE2D9',
    coverBg: '#E6ECE5',
    coverPanel: '#D2DFD1',
    fontDisplay: 'Times-BoldItalic',
    fontDisplayItalic: 'Times-Italic',
    fontBody: 'Times-Roman',
    fontBodyBold: 'Times-Bold',
    fontMono: 'Courier',
    tagline: 'Unhurried mornings & places that lingered',
  },
}

const MOOD_META = {
  sunny: { label: 'Sunny', swatch: '#E89B4C', tint: '#FDF2E4', deep: '#9E5A14' },
  mist: { label: 'Misty', swatch: '#6F93A0', tint: '#ECF2F4', deep: '#3C5B66' },
  electric: { label: 'Electric', swatch: '#8E5FB5', tint: '#F2ECF7', deep: '#5A347A' },
  slow: { label: 'Slow', swatch: '#58946D', tint: '#E8F3EC', deep: '#2F6142' },
}

const COLLAGE_LAYOUTS = ['polaroid-left', 'editorial-split', 'postcard-right', 'magazine-band']

function parseIsoDate(str) {
  if (!str) return null
  const clean = String(str).split('T')[0]
  const parts = clean.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
}

function formatDateNice(str) {
  const d = parseIsoDate(str)
  if (!d) return String(str || '')
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}

function formatMonthYear(str) {
  const d = parseIsoDate(str)
  if (!d) return ''
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}

function getDurationDays(startStr, endStr) {
  const s = parseIsoDate(startStr)
  const e = parseIsoDate(endStr)
  if (!s || !e) return null
  const diff = Math.round((e.getTime() - s.getTime()) / (24 * 60 * 60 * 1000))
  return diff >= 0 ? diff + 1 : 1
}

function classifyTrip(trip, todayIso) {
  const explicit = String(trip.status || 'auto').toLowerCase()
  if (explicit === 'completed') return 'completed'
  if (explicit === 'planned') return 'planned'
  const start = String(trip.start_date || '').split('T')[0]
  const end = String(trip.end_date || '').split('T')[0]
  if (start && start > todayIso) return 'planned'
  if (end && end > todayIso && start <= todayIso) return 'ongoing'
  return 'completed'
}

function parseHighlights(raw) {
  if (!raw) return []
  return String(raw)
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
}

function extractPhotoBuffer(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=\s]+)$/i)
  if (!match) return null
  try {
    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
    if (buf.length < 32 || buf.length > 4 * 1024 * 1024) return null
    return buf
  } catch {
    return null
  }
}

function buildGroundedCaption(trip, durationDays, isCompleted, userStyle) {
  const moodLabel = (MOOD_META[trip.mood]?.label || 'memorable').toLowerCase()
  const datePhrase = trip.start_date
    ? trip.end_date && trip.end_date !== trip.start_date
      ? `${formatDateNice(trip.start_date)} to ${formatDateNice(trip.end_date)}`
      : formatDateNice(trip.start_date)
    : 'Dates not recorded'
  const lenPhrase = durationDays ? (durationDays === 1 ? 'a single day' : `${durationDays} days`) : ''

  if (!isCompleted) {
    return lenPhrase
      ? `Scheduled for ${lenPhrase} (${datePhrase}) in ${trip.location}.`
      : `Planned journey to ${trip.location} (${datePhrase}).`
  }

  if (userStyle === 'minimalist') {
    return `${trip.location} · ${datePhrase}${durationDays ? ` · ${durationDays}d` : ''} · ${moodLabel}`
  }
  if (userStyle === 'adventurer') {
    return lenPhrase
      ? `Logged ${lenPhrase} in ${trip.location}, ${datePhrase}.`
      : `Logged in ${trip.location}, ${datePhrase}.`
  }
  if (userStyle === 'slow') {
    return lenPhrase
      ? `${lenPhrase} spent in ${trip.location} (${datePhrase}).`
      : `Time spent in ${trip.location} (${datePhrase}).`
  }
  return lenPhrase
    ? `${lenPhrase} in ${trip.location} · ${datePhrase}.`
    : `Visited ${trip.location} · ${datePhrase}.`
}

function buildCoverTitle(userName, completedCount, style) {
  const first = (userName || 'Traveler').trim().split(/\s+/)[0]
  if (completedCount === 0) {
    if (style === 'adventurer') return `${first}'s Field Notebook`
    if (style === 'minimalist') return `${first} — Travel Monograph`
    if (style === 'slow') return `${first}'s Quiet Journal`
    return `${first}'s Unwritten Trail`
  }
  if (style === 'wanderer') return `Postcards from ${first}`
  if (style === 'minimalist') return `${first} — Collected Journeys`
  if (style === 'adventurer') return `${first}'s Road & Field Log`
  if (style === 'slow') return `Unhurried Miles · ${first}`
  return `${first}'s Travel Archive`
}

function derivePersonalitySummary(user, completedTrips, resolvedStyle) {
  if (!completedTrips.length) {
    const styleLabel = ARCHIVE_THEMES[resolvedStyle]?.label || ARCHIVE_THEMES[user.travel_style]?.label || 'Editorial Sand'
    return user.bio?.trim() || `Styled in ${styleLabel} — ready for your first completed journey.`
  }

  const moodCounts = {}
  for (const t of completedTrips) {
    const m = t.mood || 'sunny'
    moodCounts[m] = (moodCounts[m] || 0) + 1
  }
  const topMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'sunny'
  const uniqueLocs = new Set(completedTrips.map((t) => String(t.location || '').trim().toLowerCase()).filter(Boolean))

  if (user.bio?.trim()) return user.bio.trim()
  return `${completedTrips.length} completed ${completedTrips.length === 1 ? 'journey' : 'journeys'} across ${uniqueLocs.size} ${uniqueLocs.size === 1 ? 'destination' : 'destinations'}, shaped most by ${(MOOD_META[topMood]?.label || 'sunny').toLowerCase()} days.`
}

// ── Archive Model Builder (shared by Preview UI & PDF Generator) ──

export function buildArchiveModel(user, trips = [], wishlist = [], themeOverride = '') {
  const todayIso = new Date().toISOString().split('T')[0]
  const rawStyle = themeOverride && ARCHIVE_THEMES[themeOverride]
    ? themeOverride
    : ARCHIVE_THEMES[user?.travel_style]
      ? user.travel_style
      : 'editorial'
  const theme = ARCHIVE_THEMES[rawStyle]

  const completedRaw = []
  const ongoingRaw = []
  const plannedRaw = []

  for (const trip of trips) {
    const bucket = classifyTrip(trip, todayIso)
    if (bucket === 'completed') completedRaw.push(trip)
    else if (bucket === 'ongoing') ongoingRaw.push(trip)
    else plannedRaw.push(trip)
  }

  // Chronological newest-first for completed memories
  completedRaw.sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')))
  plannedRaw.sort((a, b) => String(a.start_date || '').localeCompare(String(b.start_date || '')))
  ongoingRaw.sort((a, b) => String(a.start_date || '').localeCompare(String(b.start_date || '')))

  const mapEntry = (trip, index, statusLabel, isCompleted) => {
    const durationDays = getDurationDays(trip.start_date, trip.end_date)
    const moodInfo = MOOD_META[trip.mood] || MOOD_META.sunny
    const highlights = parseHighlights(trip.highlights)
    const hasPhoto = Boolean(trip.photo_data && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trip.photo_data))
    return {
      id: trip.id,
      index: index + 1,
      title: trip.title,
      location: trip.location,
      start_date: trip.start_date,
      end_date: trip.end_date,
      dateDisplay:
        trip.start_date && trip.end_date && trip.start_date !== trip.end_date
          ? `${formatDateNice(trip.start_date)} — ${formatDateNice(trip.end_date)}`
          : formatDateNice(trip.start_date || trip.end_date),
      monthYear: formatMonthYear(trip.start_date || trip.end_date),
      durationDays,
      mood: trip.mood || 'sunny',
      moodLabel: moodInfo.label,
      moodSwatch: moodInfo.swatch,
      moodTint: moodInfo.tint,
      moodDeep: moodInfo.deep,
      note: String(trip.note || '').trim(),
      highlights,
      caption: buildGroundedCaption(trip, durationDays, isCompleted, rawStyle),
      status: statusLabel,
      hasPhoto,
      photo_data: hasPhoto ? trip.photo_data : '',
      layoutVariant: COLLAGE_LAYOUTS[index % COLLAGE_LAYOUTS.length],
    }
  }

  const completedTrips = completedRaw.map((t, i) => mapEntry(t, i, 'completed', true))
  const ongoingTrips = ongoingRaw.map((t, i) => mapEntry(t, i, 'ongoing', false))
  const plannedTrips = plannedRaw.map((t, i) => mapEntry(t, i, 'planned', false))

  const totalDaysTraveled = completedTrips.reduce((sum, t) => sum + (t.durationDays || 0), 0)
  const uniqueDestinations = [...new Set(completedTrips.map((t) => t.location.trim()).filter(Boolean))]
  const years = [...new Set(completedTrips.map((t) => String(t.start_date || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort()
  const yearSpan =
    years.length === 0 ? '' : years.length === 1 ? years[0] : `${years[0]} — ${years[years.length - 1]}`

  const moodCounts = { sunny: 0, mist: 0, electric: 0, slow: 0 }
  for (const t of completedTrips) {
    if (moodCounts[t.mood] !== undefined) moodCounts[t.mood]++
  }
  const dominantMood = completedTrips.length
    ? Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'sunny'
    : null

  return {
    generatedAt: new Date().toISOString(),
    generatedDisplay: new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date()),
    user: {
      name: user?.name || 'Traveler',
      email: user?.email || '',
      home_base: user?.home_base || '',
      bio: user?.bio || '',
      travel_style: rawStyle,
      preferred_vehicle: user?.preferred_vehicle || 'car',
    },
    theme,
    cover: {
      title: buildCoverTitle(user?.name, completedTrips.length, rawStyle),
      subtitle: user?.bio?.trim() || theme.tagline,
      yearSpan,
      personalitySummary: derivePersonalitySummary(user || {}, completedTrips, rawStyle),
    },
    stats: {
      completedCount: completedTrips.length,
      ongoingCount: ongoingTrips.length,
      plannedCount: plannedTrips.length,
      wishlistCount: wishlist.length,
      uniqueDestinationCount: uniqueDestinations.length,
      totalDaysTraveled,
      dominantMood,
      dominantMoodLabel: dominantMood ? MOOD_META[dominantMood]?.label : null,
      moodCounts,
      photosCount: completedTrips.filter((t) => t.hasPhoto).length,
    },
    isEmptyArchive: completedTrips.length === 0,
    completedTrips,
    ongoingTrips,
    plannedTrips,
    wishlistItems: wishlist.map((w, i) => ({
      id: w.id,
      index: i + 1,
      title: w.title,
      location: w.location,
      season: w.season || 'Anytime',
      vibe: w.vibe || 'Curated',
    })),
    availableThemes: Object.values(ARCHIVE_THEMES).map((t) => ({
      id: t.id,
      label: t.label,
      description: t.description,
      accent: t.accent,
      paper: t.paper,
    })),
  }
}

// ── PDFKit Editorial Collage Renderer ─────────────────────────────

const PAGE_W = 595.28 // A4 width in pt
const PAGE_H = 841.89 // A4 height in pt
const MARGIN = 44

function fillPageBg(doc, color) {
  doc.save()
  doc.rect(0, 0, PAGE_W, PAGE_H).fill(color)
  doc.restore()
}

function drawFooter(doc, model, pageNum, totalPagesLabel = '') {
  const { theme } = model
  doc.save()
  doc
    .moveTo(MARGIN, PAGE_H - 36)
    .lineTo(PAGE_W - MARGIN, PAGE_H - 36)
    .lineWidth(0.5)
    .strokeColor(theme.border)
    .stroke()

  doc
    .font(theme.fontMono)
    .fontSize(7)
    .fillColor(theme.muted)
    .text(`TRIPTRAIL  ·  ${model.user.name.toUpperCase()}`, MARGIN, PAGE_H - 27, {
      lineBreak: false,
    })

  doc
    .font(theme.fontMono)
    .fontSize(7)
    .fillColor(theme.muted)
    .text(
      totalPagesLabel ? `PAGE ${pageNum} / ${totalPagesLabel}` : `PAGE ${pageNum}`,
      MARGIN,
      PAGE_H - 27,
      { width: PAGE_W - MARGIN * 2, align: 'right', lineBreak: false }
    )
  doc.restore()
}

function drawCompassEmblem(doc, cx, cy, r, accent, ink) {
  doc.save()
  doc.circle(cx, cy, r).lineWidth(1).strokeColor(ink).stroke()
  doc.circle(cx, cy, r * 0.84).lineWidth(0.5).strokeColor(accent).stroke()
  // Cardinal ticks
  doc.moveTo(cx, cy - r).lineTo(cx, cy - r * 0.72).lineWidth(1).strokeColor(ink).stroke()
  doc.moveTo(cx, cy + r).lineTo(cx, cy + r * 0.72).stroke()
  doc.moveTo(cx - r, cy).lineTo(cx - r * 0.72, cy).stroke()
  doc.moveTo(cx + r, cy).lineTo(cx + r * 0.72, cy).stroke()
  // North diamond
  doc
    .moveTo(cx, cy - r * 0.65)
    .lineTo(cx + r * 0.16, cy)
    .lineTo(cx, cy + r * 0.65)
    .lineTo(cx - r * 0.16, cy)
    .closePath()
    .fill(accent)
  doc.circle(cx, cy, r * 0.08).fill('#FFFFFF')
  doc.restore()
}

function drawStampBadge(doc, x, y, w, h, topText, mainText, accent, muted) {
  doc.save()
  doc.roundedRect(x, y, w, h, 4).lineWidth(0.9).dash(3, { space: 2 }).strokeColor(accent).stroke()
  doc.undash()
  doc
    .font('Courier')
    .fontSize(6.5)
    .fillColor(muted)
    .text(topText.toUpperCase(), x + 4, y + 6, { width: w - 8, align: 'center', lineBreak: false })
  doc
    .font('Times-Bold')
    .fontSize(9.5)
    .fillColor(accent)
    .text(mainText.toUpperCase(), x + 4, y + 16, { width: w - 8, align: 'center', lineBreak: false })
  doc.restore()
}

function drawCoverPage(doc, model) {
  const { theme, cover, stats, user } = model
  fillPageBg(doc, theme.coverBg)

  // Editorial diagonal split panel (matching Tinker·Trail aesthetic)
  doc.save()
  doc
    .moveTo(PAGE_W * 0.52, 0)
    .lineTo(PAGE_W, 0)
    .lineTo(PAGE_W, PAGE_H)
    .lineTo(PAGE_W * 0.28, PAGE_H)
    .closePath()
    .fill(theme.coverPanel)
  doc.restore()

  // Thin editorial outer frame
  doc.save()
  doc
    .opacity(0.28)
    .rect(24, 24, PAGE_W - 48, PAGE_H - 48)
    .lineWidth(0.8)
    .strokeColor(theme.ink)
    .stroke()
  doc.restore()

  // Top brand masthead
  doc
    .font(theme.fontMono)
    .fontSize(9)
    .fillColor(theme.ink)
    .text('T R I P T R A I L   ·   P E R S O N A L   T R A V E L   A R C H I V E', MARGIN, 52, {
      characterSpacing: 0.6,
    })

  // Right-side compass & style badge
  drawCompassEmblem(doc, PAGE_W - MARGIN - 42, 74, 28, theme.accent, theme.ink)

  // Edition eyebrow
  const eyebrowY = 175
  doc
    .save()
    .rect(MARGIN, eyebrowY, 44, 2.5)
    .fill(theme.accent)
    .restore()

  doc
    .font(theme.fontMono)
    .fontSize(8.5)
    .fillColor(theme.muted)
    .text(
      `${theme.label.toUpperCase()} EDITION${cover.yearSpan ? `  ·  ${cover.yearSpan}` : ''}`,
      MARGIN,
      eyebrowY + 14
    )

  // Large personalized editorial cover title
  doc
    .font(theme.fontDisplay)
    .fontSize(46)
    .fillColor(theme.ink)
    .text(cover.title, MARGIN, eyebrowY + 38, {
      width: PAGE_W - MARGIN * 2 - 40,
      lineGap: 4,
    })

  const afterTitleY = doc.y + 16
  doc
    .font(theme.fontDisplayItalic)
    .fontSize(15)
    .fillColor(theme.muted)
    .text(cover.subtitle, MARGIN, afterTitleY, {
      width: PAGE_W - MARGIN * 2 - 80,
      lineGap: 4,
    })

  // Traveler profile card (translucent editorial block)
  const cardY = 470
  doc.save()
  doc.roundedRect(MARGIN, cardY, PAGE_W - MARGIN * 2, 128, 12).fill(theme.card)
  doc.roundedRect(MARGIN, cardY, PAGE_W - MARGIN * 2, 128, 12).lineWidth(0.6).strokeColor(theme.border).stroke()
  doc.restore()

  // Initial monogram circle
  doc.save()
  doc.circle(MARGIN + 42, cardY + 64, 26).fill(theme.ink)
  doc
    .font(theme.fontDisplay)
    .fontSize(22)
    .fillColor('#FFFFFF')
    .text(user.name.charAt(0).toUpperCase(), MARGIN + 16, cardY + 52, { width: 52, align: 'center' })
  doc.restore()

  doc
    .font(theme.fontMono)
    .fontSize(7.5)
    .fillColor(theme.accent)
    .text('CURATED FOR', MARGIN + 84, cardY + 24)
  doc
    .font(theme.fontDisplay)
    .fontSize(20)
    .fillColor(theme.ink)
    .text(user.name, MARGIN + 84, cardY + 38, { width: PAGE_W - MARGIN * 2 - 110 })

  const metaBits = [user.home_base ? `From ${user.home_base}` : '', `Style: ${theme.label}`].filter(Boolean)
  doc
    .font(theme.fontMono)
    .fontSize(8)
    .fillColor(theme.muted)
    .text(metaBits.join('  ·  '), MARGIN + 84, cardY + 66)

  doc
    .font(theme.fontBody)
    .fontSize(9.5)
    .fillColor(theme.muted)
    .text(cover.personalitySummary, MARGIN + 84, cardY + 84, {
      width: PAGE_W - MARGIN * 2 - 110,
      lineGap: 2.5,
      height: 36,
      ellipsis: true,
    })

  // Factual stats strip
  const statsY = 626
  const cols = [
    { label: 'COMPLETED TRIPS', val: String(stats.completedCount) },
    { label: 'DESTINATIONS', val: String(stats.uniqueDestinationCount) },
    { label: 'DAYS TRAVELED', val: String(stats.totalDaysTraveled) },
    { label: 'PLANNED / WISHLIST', val: `${stats.plannedCount + stats.ongoingCount} / ${stats.wishlistCount}` },
  ]
  const colW = (PAGE_W - MARGIN * 2) / 4
  cols.forEach((c, idx) => {
    const cx = MARGIN + idx * colW
    if (idx > 0) {
      doc.save().moveTo(cx, statsY + 4).lineTo(cx, statsY + 44).lineWidth(0.6).strokeColor(theme.ink).opacity(0.2).stroke().restore()
    }
    doc
      .font(theme.fontDisplay)
      .fontSize(24)
      .fillColor(theme.ink)
      .text(c.val, cx, statsY, { width: colW, align: 'center' })
    doc
      .font(theme.fontMono)
      .fontSize(6.5)
      .fillColor(theme.muted)
      .text(c.label, cx, statsY + 32, { width: colW, align: 'center' })
  })

  // Bottom cover imprint
  doc
    .font(theme.fontMono)
    .fontSize(7.5)
    .fillColor(theme.muted)
    .text(`EDITION PRINTED ${model.generatedDisplay.toUpperCase()}`, MARGIN, PAGE_H - 64)
  doc
    .font(theme.fontMono)
    .fontSize(7.5)
    .fillColor(theme.muted)
    .text('BASED SOLELY ON YOUR REAL JOURNEYS', MARGIN, PAGE_H - 64, {
      width: PAGE_W - MARGIN * 2,
      align: 'right',
    })
}

function drawMemoryVisualFrame(doc, entry, x, y, w, h, rotateDeg, theme) {
  const photoBuf = extractPhotoBuffer(entry.photo_data)

  doc.save()
  const cx = x + w / 2
  const cy = y + h / 2
  doc.translate(cx, cy)
  doc.rotate(rotateDeg)
  doc.translate(-w / 2, -h / 2)

  // Polaroid shadow & card border (set opacity BEFORE fill!)
  doc.save().opacity(0.09).roundedRect(4, 5, w, h, 4).fill('#2B231D').restore()
  doc.roundedRect(0, 0, w, h, 3).fill('#FFFFFF')
  doc.roundedRect(0, 0, w, h, 3).lineWidth(0.6).strokeColor(theme.border).stroke()

  const innerPad = 9
  const innerW = w - innerPad * 2
  const innerH = h - innerPad - 28

  if (photoBuf) {
    try {
      doc.save()
      doc.rect(innerPad, innerPad, innerW, innerH).clip()
      doc.image(photoBuf, innerPad, innerPad, {
        cover: [innerW, innerH],
        align: 'center',
        valign: 'center',
      })
      doc.restore()
    } catch {
      drawTypographicArtPanel(doc, entry, innerPad, innerPad, innerW, innerH)
    }
  } else {
    drawTypographicArtPanel(doc, entry, innerPad, innerPad, innerW, innerH)
  }

  // Masking tape strip accent at top center
  doc.save()
  doc.rotate(-2, { origin: [w / 2, 0] })
  doc.opacity(0.85).rect(w / 2 - 22, -6, 44, 12).fill('#EFE6D8')
  doc.restore()

  // Polaroid bottom caption
  doc
    .font(theme.fontDisplayItalic)
    .fontSize(8)
    .fillColor(theme.muted)
    .text(entry.monthYear || entry.location, innerPad, h - 20, {
      width: innerW,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    })

  doc.restore()
}

function drawTypographicArtPanel(doc, entry, x, y, w, h) {
  doc.save()
  doc.rect(x, y, w, h).clip()
  doc.rect(x, y, w, h).fill(entry.moodTint)
  // Soft editorial watercolor circle graphics (clipped cleanly inside frame!)
  doc.save().opacity(0.24).circle(x + w * 0.84, y + h * 0.2, Math.min(w, h) * 0.38).fill(entry.moodSwatch).restore()
  doc.save().opacity(0.16).circle(x + w * 0.14, y + h * 0.86, Math.min(w, h) * 0.26).fill(entry.moodSwatch).restore()

  // Center location monogram + mood label
  const initials = (entry.location || entry.title || 'TT')
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('')

  doc
    .save()
    .opacity(0.88)
    .font('Times-Bold')
    .fontSize(Math.min(44, w * 0.28))
    .fillColor(entry.moodDeep)
    .text(initials, x, y + h * 0.32, { width: w, align: 'center', lineBreak: false })
    .restore()

  doc
    .font('Courier')
    .fontSize(6.5)
    .fillColor(entry.moodDeep)
    .text(`${entry.moodLabel.toUpperCase()} MEMORY · NO. ${String(entry.index).padStart(2, '0')}`, x + 8, y + h - 18, {
      width: w - 16,
      align: 'center',
      lineBreak: false,
    })
  doc.restore()
}

function drawCollageMemoryCard(doc, entry, y, cardH, model) {
  const { theme } = model
  const cardW = PAGE_W - MARGIN * 2
  const variant = entry.layoutVariant

  // Card backing
  doc.save()
  doc.roundedRect(MARGIN, y, cardW, cardH, 10).fill(theme.card)
  doc.roundedRect(MARGIN, y, cardW, cardH, 10).lineWidth(0.7).strokeColor(theme.border).stroke()
  doc.restore()

  // Subtle top mood accent bar
  doc.save()
  doc.rect(MARGIN + 16, y, 56, 3).fill(entry.moodSwatch)
  doc.restore()

  const photoRight = variant === 'postcard-right' || variant === 'editorial-split'
  const frameW = variant === 'magazine-band' ? 205 : 192
  const frameH = cardH - 40
  const frameX = photoRight ? MARGIN + cardW - frameW - 18 : MARGIN + 18
  const frameY = y + 20
  const rotateDeg = variant === 'polaroid-left' ? -2.2 : variant === 'postcard-right' ? 2.1 : variant === 'editorial-split' ? 1.1 : -1.2

  drawMemoryVisualFrame(doc, entry, frameX, frameY, frameW, frameH, rotateDeg, theme)

  // Text column
  const textX = photoRight ? MARGIN + 22 : MARGIN + frameW + 38
  const textW = cardW - frameW - 60
  let cursorY = y + 24

  // Stamp badge top-right of text column
  drawStampBadge(
    doc,
    textX + textW - 74,
    cursorY - 2,
    72,
    30,
    entry.moodLabel,
    `NO. ${String(entry.index).padStart(2, '0')}`,
    entry.moodDeep,
    theme.muted
  )

  // Eyebrow location
  doc
    .font(theme.fontMono)
    .fontSize(7.5)
    .fillColor(theme.accent)
    .text(entry.location.toUpperCase(), textX, cursorY, { width: textW - 82, lineBreak: false, ellipsis: true })
  cursorY += 13

  doc
    .font(theme.fontMono)
    .fontSize(7)
    .fillColor(theme.muted)
    .text(entry.dateDisplay, textX, cursorY, { width: textW - 82, lineBreak: false, ellipsis: true })
  cursorY += 24

  // Editorial Title
  doc
    .font(theme.fontDisplay)
    .fontSize(variant === 'magazine-band' ? 22 : 19)
    .fillColor(theme.ink)
    .text(entry.title, textX, cursorY, { width: textW, lineGap: 1.5, height: 54, ellipsis: true })
  cursorY = doc.y + 8

  // Thin rule
  doc.save().moveTo(textX, cursorY).lineTo(textX + 36, cursorY).lineWidth(0.8).strokeColor(theme.accent).stroke().restore()
  cursorY += 10

  // Real user reflection verbatim (never fabricated)
  if (entry.note) {
    const quoteMaxH = entry.highlights.length ? 86 : 122
    doc
      .font(theme.fontDisplayItalic)
      .fontSize(10.5)
      .fillColor(theme.ink)
      .text(`“${entry.note}”`, textX, cursorY, {
        width: textW,
        lineGap: 3,
        height: quoteMaxH,
        ellipsis: true,
      })
    cursorY = doc.y + 10
  } else {
    doc
      .font(theme.fontBody)
      .fontSize(9.5)
      .fillColor(theme.muted)
      .text('No written reflection was recorded for this trip.', textX, cursorY, {
        width: textW,
        lineGap: 2,
      })
    cursorY = doc.y + 10
  }

  // User-entered highlights pills
  if (entry.highlights.length) {
    doc
      .font(theme.fontMono)
      .fontSize(6.5)
      .fillColor(theme.muted)
      .text('HIGHLIGHTS', textX, cursorY)
    cursorY += 10
    doc
      .font(theme.fontBody)
      .fontSize(8.2)
      .fillColor(theme.ink)
      .text(entry.highlights.map((h) => `• ${h}`).join('   '), textX, cursorY, {
        width: textW,
        lineGap: 2,
        height: 36,
        ellipsis: true,
      })
  }

  // Bottom grounded narrative caption
  doc
    .font(theme.fontMono)
    .fontSize(7)
    .fillColor(theme.muted)
    .text(entry.caption, textX, y + cardH - 24, { width: textW, lineBreak: false, ellipsis: true })
}

function drawEmptyStateJournalPage(doc, model) {
  const { theme, stats } = model
  doc.addPage()
  fillPageBg(doc, theme.paper)

  drawCompassEmblem(doc, PAGE_W / 2, 190, 44, theme.accent, theme.ink)

  doc
    .font(theme.fontMono)
    .fontSize(8.5)
    .fillColor(theme.accent)
    .text('EMPTY CHAPTER  ·  NO COMPLETED TRIPS YET', MARGIN, 260, {
      width: PAGE_W - MARGIN * 2,
      align: 'center',
    })

  doc
    .font(theme.fontDisplay)
    .fontSize(30)
    .fillColor(theme.ink)
    .text('Your story is waiting for its first stamp.', MARGIN + 30, 286, {
      width: PAGE_W - MARGIN * 2 - 60,
      align: 'center',
      lineGap: 4,
    })

  doc
    .font(theme.fontDisplayItalic)
    .fontSize(12)
    .fillColor(theme.muted)
    .text(
      'TripTrail never fabricates memories, dates, or photographs. Once you complete a journey and capture your reflections, this archive transforms into a personalized collage journal of where you have truly been.',
      MARGIN + 52,
      368,
      { width: PAGE_W - MARGIN * 2 - 104, align: 'center', lineGap: 4 }
    )

  // Blank printable ruled journal card
  const boxY = 470
  doc.save()
  doc.roundedRect(MARGIN + 20, boxY, PAGE_W - MARGIN * 2 - 40, 240, 12).fill(theme.card)
  doc.roundedRect(MARGIN + 20, boxY, PAGE_W - MARGIN * 2 - 40, 240, 12).lineWidth(0.8).dash(4, { space: 3 }).strokeColor(theme.border).stroke()
  doc.undash()
  doc.restore()

  doc
    .font(theme.fontMono)
    .fontSize(7.5)
    .fillColor(theme.accent)
    .text('FIRST MEMORY PROMPT  ·  DESTINATION & DATE', MARGIN + 48, boxY + 26)

  for (let i = 0; i < 6; i++) {
    const ly = boxY + 62 + i * 26
    doc
      .save()
      .moveTo(MARGIN + 48, ly)
      .lineTo(PAGE_W - MARGIN - 48, ly)
      .lineWidth(0.5)
      .strokeColor(theme.border)
      .stroke()
      .restore()
  }

  if (stats.plannedCount > 0 || stats.ongoingCount > 0 || stats.wishlistCount > 0) {
    doc
      .font(theme.fontMono)
      .fontSize(7.5)
      .fillColor(theme.muted)
      .text(
        `Your ${stats.plannedCount + stats.ongoingCount} upcoming ${stats.plannedCount + stats.ongoingCount === 1 ? 'trip' : 'trips'} and ${stats.wishlistCount} wishlist ${stats.wishlistCount === 1 ? 'pin' : 'pins'} appear separately on the following page.`,
        MARGIN + 20,
        742,
        { width: PAGE_W - MARGIN * 2 - 40, align: 'center' }
      )
  }

  drawFooter(doc, model, 2)
}

function drawSectionHeader(doc, theme, eyebrow, title, subtitle, y = 52) {
  doc
    .save()
    .rect(MARGIN, y, 36, 2.5)
    .fill(theme.accent)
    .restore()
  doc
    .font(theme.fontMono)
    .fontSize(8)
    .fillColor(theme.accent)
    .text(eyebrow.toUpperCase(), MARGIN, y + 10)
  doc
    .font(theme.fontDisplay)
    .fontSize(26)
    .fillColor(theme.ink)
    .text(title, MARGIN, y + 24)
  if (subtitle) {
    doc
      .font(theme.fontBody)
      .fontSize(9.5)
      .fillColor(theme.muted)
      .text(subtitle, MARGIN, y + 58, { width: PAGE_W - MARGIN * 2 })
    return y + 84
  }
  return y + 66
}

export async function generateArchivePdf(model) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 0,
        info: {
          Title: model.cover.title,
          Author: model.user.name,
          Subject: 'TripTrail Personalized Visual Travel Archive',
          Creator: 'TripTrail Editorial Archive Engine',
        },
        bufferPages: true,
      })

      const chunks = []
      doc.on('data', (chunk) => chunks.push(chunk))
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      const { theme, completedTrips, ongoingTrips, plannedTrips, wishlistItems } = model
      let pageNum = 1

      // 1. Cover Page
      drawCoverPage(doc, model)

      // 2. Completed Journeys Collage Pages (or Empty-State Journal)
      if (completedTrips.length === 0) {
        pageNum++
        drawEmptyStateJournalPage(doc, model)
      } else {
        for (let i = 0; i < completedTrips.length; i += 2) {
          doc.addPage()
          pageNum++
          fillPageBg(doc, theme.paper)

          const isFirstMemPage = i === 0
          let yCursor = isFirstMemPage
            ? drawSectionHeader(
                doc,
                theme,
                'COMPLETED MEMORIES  ·  VISITED',
                'Captured Journeys',
                `${model.stats.completedCount} completed ${model.stats.completedCount === 1 ? 'trip' : 'trips'} across ${model.stats.uniqueDestinationCount} ${model.stats.uniqueDestinationCount === 1 ? 'destination' : 'destinations'}${model.cover.yearSpan ? ` (${model.cover.yearSpan})` : ''}.`
              )
            : 52

          const remaining = completedTrips.slice(i, i + 2)
          const availH = PAGE_H - yCursor - 56
          const cardGap = 22
          const cardH = remaining.length === 2 ? Math.min(315, (availH - cardGap) / 2) : Math.min(340, availH)

          remaining.forEach((entry, idx) => {
            drawCollageMemoryCard(doc, entry, yCursor + idx * (cardH + cardGap), cardH, model)
            if (idx === 0 && remaining.length === 2) {
              // Subtle dashed connector between scrapbook cards
              doc.save()
              doc
                .moveTo(PAGE_W / 2, yCursor + cardH + 2)
                .lineTo(PAGE_W / 2, yCursor + cardH + cardGap - 2)
                .lineWidth(0.9)
                .dash(2.5, { space: 2.5 })
                .strokeColor(theme.accent)
                .opacity(0.6)
                .stroke()
              doc.undash()
              doc.restore()
            }
          })

          drawFooter(doc, model, pageNum)
        }
      }

      // 3. Separate Planned / Ongoing & Wishlist Section (NEVER conflated with completed trips)
      const hasFutureSection = ongoingTrips.length > 0 || plannedTrips.length > 0 || wishlistItems.length > 0
      if (hasFutureSection) {
        doc.addPage()
        pageNum++
        fillPageBg(doc, theme.paper)

        let y = drawSectionHeader(
          doc,
          theme,
          'FUTURE HORIZONS  ·  NOT YET COMPLETED',
          'Upcoming & Wishlist',
          'Places planned for ahead or saved as inspiration — kept distinct from your completed travel memories.'
        )

        const drawFutureCard = (item, badgeText, badgeColor, yPos) => {
          const cardW = PAGE_W - MARGIN * 2
          const h = item.note ? 76 : 58
          doc.save()
          doc.roundedRect(MARGIN, yPos, cardW, h, 8).fill(theme.card)
          doc.roundedRect(MARGIN, yPos, cardW, h, 8).lineWidth(0.7).dash(3, { space: 2 }).strokeColor(theme.border).stroke()
          doc.undash()
          doc.restore()

          doc.save()
          doc.opacity(0.14).roundedRect(MARGIN + 14, yPos + 12, 82, 16, 4).fill(badgeColor)
          doc.restore()
          doc
            .font(theme.fontMono)
            .fontSize(6.5)
            .fillColor(badgeColor)
            .text(badgeText, MARGIN + 14, yPos + 17, { width: 82, align: 'center', lineBreak: false })

          doc
            .font(theme.fontDisplay)
            .fontSize(13)
            .fillColor(theme.ink)
            .text(item.title, MARGIN + 108, yPos + 12, { width: cardW - 270, lineBreak: false, ellipsis: true })
          doc
            .font(theme.fontMono)
            .fontSize(7.2)
            .fillColor(theme.muted)
            .text(item.location, MARGIN + 108, yPos + 30, { width: cardW - 270, lineBreak: false, ellipsis: true })

          doc
            .font(theme.fontMono)
            .fontSize(7)
            .fillColor(theme.muted)
            .text(item.rightMeta, MARGIN + cardW - 158, yPos + 15, { width: 144, align: 'right', lineBreak: false, ellipsis: true })

          if (item.note) {
            doc
              .font(theme.fontDisplayItalic)
              .fontSize(8.8)
              .fillColor(theme.muted)
              .text(`“${item.note}”`, MARGIN + 14, yPos + 49, {
                width: cardW - 28,
                lineBreak: false,
                ellipsis: true,
              })
          }
          return h + 10
        }

        const checkPageSpace = (needed) => {
          if (y + needed > PAGE_H - 58) {
            drawFooter(doc, model, pageNum)
            doc.addPage()
            pageNum++
            fillPageBg(doc, theme.paper)
            y = 54
          }
        }

        if (ongoingTrips.length > 0) {
          doc.font(theme.fontMono).fontSize(7.5).fillColor(theme.secondary).text('CURRENTLY UNDERWAY', MARGIN, y)
          y += 14
          for (const t of ongoingTrips) {
            checkPageSpace(88)
            y += drawFutureCard(
              { title: t.title, location: t.location, note: t.note, rightMeta: t.dateDisplay },
              'IN PROGRESS',
              theme.secondary,
              y
            )
          }
          y += 10
        }

        if (plannedTrips.length > 0) {
          checkPageSpace(40)
          doc.font(theme.fontMono).fontSize(7.5).fillColor(theme.accent).text('PLANNED TRIPS (NOT YET VISITED)', MARGIN, y)
          y += 14
          for (const t of plannedTrips) {
            checkPageSpace(88)
            y += drawFutureCard(
              { title: t.title, location: t.location, note: t.note, rightMeta: t.dateDisplay },
              'PLANNED',
              theme.accent,
              y
            )
          }
          y += 10
        }

        if (wishlistItems.length > 0) {
          checkPageSpace(40)
          doc.font(theme.fontMono).fontSize(7.5).fillColor(theme.muted).text('WISHLIST DESTINATIONS (SAVED IDEAS)', MARGIN, y)
          y += 14
          for (const w of wishlistItems) {
            checkPageSpace(70)
            y += drawFutureCard(
              { title: w.title, location: w.location, note: '', rightMeta: `${w.season} · ${w.vibe}` },
              'WISHLIST',
              '#647280',
              y
            )
          }
        }

        drawFooter(doc, model, pageNum)
      }

      // 4. Closing Colophon & Index Page (when user has completed memories)
      if (completedTrips.length > 0) {
        doc.addPage()
        pageNum++
        fillPageBg(doc, theme.coverBg)

        drawCompassEmblem(doc, PAGE_W / 2, 140, 32, theme.accent, theme.ink)
        doc
          .font(theme.fontDisplay)
          .fontSize(22)
          .fillColor(theme.ink)
          .text('Journey Index', MARGIN, 196, { width: PAGE_W - MARGIN * 2, align: 'center' })
        doc
          .font(theme.fontMono)
          .fontSize(7.5)
          .fillColor(theme.muted)
          .text('COMPLETED TRIPS IN CHRONOLOGICAL ARCHIVE', MARGIN, 224, { width: PAGE_W - MARGIN * 2, align: 'center' })

        let iy = 258
        const maxRows = Math.min(completedTrips.length, 16)
        for (let i = 0; i < maxRows; i++) {
          const t = completedTrips[i]
          doc
            .font(theme.fontMono)
            .fontSize(7.5)
            .fillColor(theme.accent)
            .text(String(t.index).padStart(2, '0'), MARGIN + 24, iy, { width: 24 })
          doc
            .font(theme.fontDisplay)
            .fontSize(11)
            .fillColor(theme.ink)
            .text(t.title, MARGIN + 52, iy - 2, { width: 230, lineBreak: false, ellipsis: true })
          doc
            .font(theme.fontBody)
            .fontSize(9)
            .fillColor(theme.muted)
            .text(t.location, MARGIN + 290, iy - 1, { width: 120, lineBreak: false, ellipsis: true })
          doc
            .font(theme.fontMono)
            .fontSize(7.5)
            .fillColor(theme.muted)
            .text(t.monthYear || t.start_date, PAGE_W - MARGIN - 110, iy, { width: 96, align: 'right', lineBreak: false })

          doc.save().moveTo(MARGIN + 24, iy + 18).lineTo(PAGE_W - MARGIN - 14, iy + 18).lineWidth(0.4).strokeColor(theme.border).stroke().restore()
          iy += 28
        }

        doc
          .font(theme.fontDisplayItalic)
          .fontSize(11)
          .fillColor(theme.muted)
          .text(
            `Compiled exclusively from ${model.user.name}'s TripTrail account on ${model.generatedDisplay}.`,
            MARGIN,
            PAGE_H - 94,
            { width: PAGE_W - MARGIN * 2, align: 'center' }
          )

        drawFooter(doc, model, pageNum)
      }

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}
