
import { getPlayersForTeam, getTeamStats } from './nflCalculations'
import { leagueAverages } from './leagueAverages'

// NFL Analytics v1.3 — EXPERIMENTAL offensive-line injury impact.
// Manual position flags only; no starter identities or blocking grades.
// Coefficients below are provisional hypotheses, not measured player values.
// This module does not change any prediction until gameConditions.js calls it.

const POSITIONS = {
  LT: { name: 'Left Tackle', baseImpact: 0.027, passWeight: 0.80 },
  LG: { name: 'Left Guard', baseImpact: 0.019, passWeight: 0.38 },
  C:  { name: 'Center', baseImpact: 0.023, passWeight: 0.50 },
  RG: { name: 'Right Guard', baseImpact: 0.019, passWeight: 0.38 },
  RT: { name: 'Right Tackle', baseImpact: 0.025, passWeight: 0.75 }
}

const RECENCY_DECAY = 0.90
const DEFAULT_PASS_SHARE = 0.56
const UNKNOWN_MISSED_GAMES_PRESENCE = 0.65
const MAX_TEAM_REDUCTION = 0.09
const MAX_TEAM_INCREASE = 0.07

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

const count = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function parseMissedGames(value) {
  if (value === '' || value === null || value === undefined) {
    return null
  }

  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.trunc(parsed)
    : null
}

// Weight ALL available games, with more recent play calls contributing more.
// Attempts are QB pass attempts; carries include QB and non-QB rushes.
// This is a play-call approximation, not a pass-blocking efficiency metric.
function getTeamPlayMix(teamId) {
  const games = new Map()

  for (const row of getPlayersForTeam(teamId) ?? []) {
    if (row.season_type !== 'REG' || !row.game_id) continue

    const id = String(row.game_id)

    if (!games.has(id)) {
      games.set(id, {
        id,
        week: count(row.week),
        passAttempts: 0,
        rushAttempts: 0
      })
    }

    const game = games.get(id)

    if (row.position === 'QB') {
      game.passAttempts += count(row.attempts)
    }

    game.rushAttempts += count(row.carries)
  }

  const recentFirst = [...games.values()].sort(
    (a, b) => b.week - a.week || b.id.localeCompare(a.id)
  )

  let weightedPasses = 0
  let weightedRushes = 0

  recentFirst.forEach((game, index) => {
    const weight = RECENCY_DECAY ** index
    weightedPasses += game.passAttempts * weight
    weightedRushes += game.rushAttempts * weight
  })

  const combined = weightedPasses + weightedRushes

  return {
    sampleGames: recentFirst.length,
    passShare: combined > 0
      ? clamp(weightedPasses / combined, 0.25, 0.80)
      : DEFAULT_PASS_SHARE,
    source: combined > 0
      ? 'Recorded team play mix'
      : 'Default play mix'
  }
}

// Defensive yards allowed provide a WEAK matchup proxy, not direct
// information about a defensive front or pass rush.
// Keep its influence small.
function getDefenseFactors(opponentId) {
  const defense = getTeamStats(opponentId)

  const leaguePass = count(leagueAverages?.passing)
  const leagueRush = count(leagueAverages?.rushing)

  const factor = (allowed, leagueAverage) => {
    if (
      !defense?.gamesPlayed ||
      !leagueAverage ||
      !count(allowed)
    ) {
      return 1
    }

    const relativeStrength = clamp(
      (leagueAverage - allowed) / leagueAverage,
      -0.30,
      0.30
    )

    return clamp(
      1 + 0.15 * relativeStrength,
      0.955,
      1.045
    )
  }

  return {
    passing: factor(defense?.passAllowed, leaguePass),
    rushing: factor(defense?.rushAllowed, leagueRush)
  }
}

// Estimate how often the baseline already reflected a healthy starter.
//
// If the starter has missed N recent games, those games are excluded
// from the recency-weighted healthy share.
//
// The manual number is authoritative; individual OL availability
// cannot be inferred from this player dataset.
function baselineHealthyShare(sampleGames, missedGames) {
  if (missedGames === null || sampleGames === 0) {
    return UNKNOWN_MISSED_GAMES_PRESENCE
  }

  const missed = Math.min(missedGames, sampleGames)

  let totalWeight = 0
  let healthyWeight = 0

  for (let index = 0; index < sampleGames; index++) {
    const weight = RECENCY_DECAY ** index

    totalWeight += weight

    if (index >= missed) {
      healthyWeight += weight
    }
  }

  return totalWeight > 0
    ? healthyWeight / totalWeight
    : 0
}

function calculatePositionImpact(selection, playMix, defense) {
  const position = POSITIONS[selection.position]

  const missedGames = parseMissedGames(
    selection.missedGames
  )

  const healthyShare = baselineHealthyShare(
    playMix.sampleGames,
    missedGames
  )

  const passWeight = position.passWeight
  const runWeight = 1 - passWeight

  // Normalize relative to a neutral team:
  // 56% pass / 44% run.
  const baselineFit =
    passWeight * DEFAULT_PASS_SHARE +
    runWeight * (1 - DEFAULT_PASS_SHARE)

  const actualFit =
    passWeight * playMix.passShare +
    runWeight * (1 - playMix.passShare)

  const playStyleFactor = clamp(
    actualFit / baselineFit,
    0.75,
    1.25
  )

  const matchupFactor =
    passWeight * defense.passing +
    runWeight * defense.rushing

  const fullPotential =
    position.baseImpact *
    playStyleFactor *
    matchupFactor

  const currentHealthyShare =
    selection.status === 'returning' ? 1 : 0

  const adjustment =
    fullPotential *
    (currentHealthyShare - healthyShare)

  return {
    position: selection.position,
    positionName: position.name,
    status: selection.status,
    missedGames,

    historicalHealthySharePct:
      healthyShare * 100,

    fullPotentialPct:
      fullPotential * 100,

    playStyleFactor,
    matchupFactor,

    adjustment,
    adjustmentPct:
      adjustment * 100
  }
}

// Combining impacts prevents simply adding five independent
// percentages without allowing for overlapping line disruption.
function combineSameSign(impacts, positive) {
  return 1 - impacts.reduce((remaining, impact) => {
    const fraction = positive
      ? Math.max(0, impact.adjustment)
      : Math.max(0, -impact.adjustment)

    return remaining * (
      1 - clamp(fraction, 0, 0.95)
    )
  }, 1)
}

/*
Example:

getOffensiveLineAdjustment('KC', 'PHI', [
  {
    position: 'LT',
    status: 'out',
    missedGames: 0
  },
  {
    position: 'RG',
    status: 'returning',
    missedGames: 5
  }
])

Returns a multiplier for KC's projected points only.
It does NOT change any existing model until explicitly integrated.
*/
export function getOffensiveLineAdjustment(
  teamId,
  opponentId,
  selections = []
) {
  const selected = Array.isArray(selections)
    ? selections
    : []

  const playMix = getTeamPlayMix(teamId)
  const defense = getDefenseFactors(opponentId)

  const seenPositions = new Set()
  const impacts = []

  for (const item of selected) {
    if (
      !item ||
      !Object.prototype.hasOwnProperty.call(
        POSITIONS,
        item.position
      ) ||
      !['out', 'returning'].includes(item.status) ||
      seenPositions.has(item.position)
    ) {
      continue
    }

    seenPositions.add(item.position)

    impacts.push(
      calculatePositionImpact(
        item,
        playMix,
        defense
      )
    )
  }

  const reduction = Math.min(
    combineSameSign(impacts, false),
    MAX_TEAM_REDUCTION
  )

  const increase = Math.min(
    combineSameSign(impacts, true),
    MAX_TEAM_INCREASE
  )

  const adjustment = increase - reduction

  return {
    teamId,
    opponentId,

    multiplier: 1 + adjustment,
    adjustmentPct: adjustment * 100,

    reductionPct: reduction * 100,
    increasePct: increase * 100,

    selectedPositions: impacts.length,

    appliedPositions: impacts.filter(
      item => item.adjustment !== 0
    ).length,

    passSharePct:
      playMix.passShare * 100,

    runSharePct:
      (1 - playMix.passShare) * 100,

    sampleGames:
      playMix.sampleGames,

    playMixSource:
      playMix.source,

    defenseFactors: defense,

    impacts,
    experimental: true
  }
}
