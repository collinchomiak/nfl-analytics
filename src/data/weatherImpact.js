
import { getPlayersForTeam } from './nflCalculations'

// NFL Analytics v1.3 — EXPERIMENTAL weather adjustments.
// Uses manual conditions and recent team pass/run volume.
// Coefficients are research assumptions, NOT measured weather effects.
// This module does not alter any prediction until gameConditions.js calls it.

const RECENCY_DECAY = 0.90
const DEFAULT_PASS_SHARE = 0.56
const MAX_WEATHER_REDUCTION = 0.12

// Provisional fractional scoring penalties if every play were a pass/run.
// Each condition is weighted by the team's observed offensive play mix.
const CONDITIONS = [
  {
    key: 'heavyRain',
    label: 'Heavy rain',
    passPenalty: 0.045,
    runPenalty: 0.023
  },
  {
    key: 'strongWind',
    label: 'Strong wind',
    passPenalty: 0.075,
    runPenalty: 0.008
  },
  {
    key: 'snow',
    label: 'Snow',
    passPenalty: 0.050,
    runPenalty: 0.027
  }
]

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

function nonnegative(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

// Enforce the roof rule even if another caller passes conflicting flags.
export function normalizeGameWeather(conditions = {}) {
  const roofClosed = conditions?.roofClosed === true

  return {
    roofClosed,
    heavyRain: !roofClosed && conditions?.heavyRain === true,
    strongWind: !roofClosed && conditions?.strongWind === true,
    snow: !roofClosed && conditions?.snow === true
  }
}

function getTeamPlayMix(teamId) {
  const games = new Map()

  for (const row of getPlayersForTeam(teamId) ?? []) {
    if (row?.season_type !== 'REG' || !row.game_id) continue

    const id = String(row.game_id)

    if (!games.has(id)) {
      games.set(id, {
        id,
        week: nonnegative(row.week),
        passes: 0,
        rushes: 0
      })
    }

    const game = games.get(id)

    // Count team QB pass attempts only once, rather than receiver targets.
    if (row.position === 'QB') {
      game.passes += nonnegative(row.attempts)
    }

    // Includes designed rushes and QB rush attempts where recorded.
    game.rushes += nonnegative(row.carries)
  }

  const newestFirst = [...games.values()].sort(
    (a, b) => b.week - a.week || b.id.localeCompare(a.id)
  )

  let weightedPasses = 0
  let weightedRushes = 0

  newestFirst.forEach((game, index) => {
    const weight = RECENCY_DECAY ** index
    weightedPasses += game.passes * weight
    weightedRushes += game.rushes * weight
  })

  const total = weightedPasses + weightedRushes
  const passShare = total > 0
    ? clamp(weightedPasses / total, 0.25, 0.80)
    : DEFAULT_PASS_SHARE

  return {
    passShare,
    runShare: 1 - passShare,
    sampleGames: newestFirst.length,
    source: total > 0
      ? 'Recorded recent pass/run attempts'
      : 'Default assumed 56% pass mix'
  }
}

// Returns a multiplier for THIS offense's projected points.
// Call separately for the away and home teams, using the SAME conditions.
// Severe weather is assumed to reduce scoring in this first prototype;
// actual direction, size, and interactions require historical testing.
export function getWeatherAdjustment(teamId, conditions = {}) {
  const weather = normalizeGameWeather(conditions)
  const playMix = getTeamPlayMix(teamId)

  const impacts = CONDITIONS
    .filter(condition => weather[condition.key])
    .map(condition => {
      const passingContribution =
        playMix.passShare * condition.passPenalty
      const rushingContribution =
        playMix.runShare * condition.runPenalty
      const reduction = passingContribution + rushingContribution

      return {
        key: condition.key,
        label: condition.label,
        passingContributionPct: passingContribution * 100,
        rushingContributionPct: rushingContribution * 100,
        rawReductionPct: reduction * 100,
        reduction
      }
    })

  // Multiplication introduces diminishing returns for overlapping events;
  // it avoids simply summing three independent full deductions.
  const remainingScoringShare = impacts.reduce(
    (remaining, impact) => remaining * (1 - impact.reduction),
    1
  )

  const uncappedReduction = 1 - remainingScoringShare
  const reduction = Math.min(uncappedReduction, MAX_WEATHER_REDUCTION)

  return {
    teamId,
    conditions: weather,
    activeConditions: impacts.length,
    roofClosed: weather.roofClosed,
    multiplier: 1 - reduction,
    adjustmentPct: -reduction * 100,
    reductionPct: reduction * 100,
    uncappedReductionPct: uncappedReduction * 100,
    capApplied: uncappedReduction > MAX_WEATHER_REDUCTION,
    passSharePct: playMix.passShare * 100,
    runSharePct: playMix.runShare * 100,
    sampleGames: playMix.sampleGames,
    playMixSource: playMix.source,
    impacts,
    experimental: true
  }
}
