
import { getPlayersForTeam, getTeamStats } from './nflCalculations'
import { leagueAverages } from './leagueAverages'

// NFL Analytics v1.3 — EXPERIMENTAL defensive injury / return impact.
// A defender's absence changes the OPPOSING offense's expected scoring.
// Positions, availability, and importance are supplied manually.
// The current dataset does not verify defensive player injuries or grades.
// This file does not affect predictions until gameConditions.js uses it.

const POSITION_GROUPS = {
  EDGE: { baseImpact: 0.024, passWeight: 0.83 },
  DT: { baseImpact: 0.019, passWeight: 0.28 },
  LB: { baseImpact: 0.018, passWeight: 0.48 },
  CB: { baseImpact: 0.022, passWeight: 0.92 },
  S: { baseImpact: 0.018, passWeight: 0.70 }
}

const VALID_SLOTS = new Set([
  'EDGE1', 'EDGE2', 'DT1', 'DT2', 'LB1', 'LB2',
  'CB1', 'CB2', 'CB3', 'S1', 'S2'
])

const IMPORTANCE = {
  key: 1.20,
  starter: 0.80,
  rotation: 0.40
}

const RECENCY_DECAY = 0.90
const DEFAULT_PASS_SHARE = 0.56
const UNKNOWN_HEALTHY_SHARE = 0.65
const MAX_OPPONENT_SCORING_INCREASE = 0.12
const MAX_OPPONENT_SCORING_DECREASE = 0.09

const clamp = (value, low, high) =>
  Math.min(high, Math.max(low, value))

const positiveNumber = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function parseMissedGames(value) {
  if (value === '' || value === null || value === undefined) {
    return null
  }

  const number = Number(value)

  return Number.isFinite(number) && number >= 0
    ? Math.trunc(number)
    : null
}

// Weight all available games, emphasizing recent play calls.
// This describes the OPPOSING offense, not the injured defense.

function getOffensivePlayMix(offenseTeamId) {
  const games = new Map()

  for (const row of getPlayersForTeam(offenseTeamId) ?? []) {
    if (row.season_type !== 'REG' || !row.game_id) continue

    const gameId = String(row.game_id)

    if (!games.has(gameId)) {
      games.set(gameId, {
        gameId,
        week: positiveNumber(row.week),
        passes: 0,
        rushes: 0
      })
    }

    const game = games.get(gameId)

    if (row.position === 'QB') {
      game.passes += positiveNumber(row.attempts)
    }

    game.rushes += positiveNumber(row.carries)
  }

  const recentFirst = [...games.values()].sort(
    (a, b) => b.week - a.week || b.gameId.localeCompare(a.gameId)
  )

  let passes = 0
  let rushes = 0

  recentFirst.forEach((game, index) => {
    const weight = RECENCY_DECAY ** index

    passes += game.passes * weight
    rushes += game.rushes * weight
  })

  const opportunities = passes + rushes

  const passShare = opportunities > 0
    ? clamp(passes / opportunities, 0.25, 0.80)
    : DEFAULT_PASS_SHARE

  return {
    passShare,
    runShare: 1 - passShare,
    games: recentFirst.length,
    source: opportunities > 0
      ? 'Recorded offensive play mix'
      : 'Default play mix'
  }
}

// Defensive yards allowed are a limited team-strength proxy,
// not proof that any particular defender caused those results.
//
// Keep contextual adjustments small.

function getDefensiveContext(defenseTeamId) {
  const team = getTeamStats(defenseTeamId)

  const factor = (allowed, leagueAverage) => {
    const league = positiveNumber(leagueAverage)
    const actual = positiveNumber(allowed)

    if (
      !team?.gamesPlayed ||
      league === 0 ||
      actual === 0
    ) {
      return 1
    }

    const relativeStrength = clamp(
      (league - actual) / league,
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
    sampleGames: team?.gamesPlayed ?? 0,

    passing: factor(
      team?.passAllowed,
      leagueAverages?.passing
    ),

    rushing: factor(
      team?.rushAllowed,
      leagueAverages?.rushing
    )
  }
}

// Estimate how much of the defensive baseline reflects
// the defender being available.
//
// The games-missed count is supplied manually.
// Individual defensive participation is not in our dataset.

function baselineHealthyShare(sampleGames, missedGames) {
  if (missedGames === null || sampleGames <= 0) {
    return UNKNOWN_HEALTHY_SHARE
  }

  const missed = Math.min(sampleGames, missedGames)

  let allWeight = 0
  let healthyWeight = 0

  for (let index = 0; index < sampleGames; index++) {
    const weight = RECENCY_DECAY ** index

    allWeight += weight

    if (index >= missed) {
      healthyWeight += weight
    }
  }

  return allWeight > 0
    ? healthyWeight / allWeight
    : UNKNOWN_HEALTHY_SHARE
}

// Translate interface slots into defensive position groups.

function positionGroup(slot) {
  if (slot.startsWith('EDGE')) return 'EDGE'
  if (slot.startsWith('DT')) return 'DT'
  if (slot.startsWith('LB')) return 'LB'
  if (slot.startsWith('CB')) return 'CB'

  return 'S'
}

// Calculate one selected defender's estimated effect
// on the OPPOSING offense.

function calculateDefenderImpact(selection, offense, defense) {
  const group = positionGroup(selection.position)
  const position = POSITION_GROUPS[group]

  const importance = Object.prototype.hasOwnProperty.call(
    IMPORTANCE,
    selection.importance
  )
    ? selection.importance
    : 'starter'

  const missedGames = parseMissedGames(
    selection.missedGames
  )

  const historicalHealthyShare = baselineHealthyShare(
    defense.sampleGames,
    missedGames
  )

  const passWeight = position.passWeight
  const runWeight = 1 - passWeight

  // Normalize against a neutral offensive play mix.

  const neutralFit =
    passWeight * DEFAULT_PASS_SHARE +
    runWeight * (1 - DEFAULT_PASS_SHARE)

  const matchupFit =
    passWeight * offense.passShare +
    runWeight * offense.runShare

  const playStyleFactor = clamp(
    matchupFit / neutralFit,
    0.75,
    1.25
  )

  const defensiveStrengthFactor =
    passWeight * defense.passing +
    runWeight * defense.rushing

  // Estimated full impact of this defender.
  // This represents a provisional scoring sensitivity,
  // not an observed individual player grade.

  const fullPotential =
    position.baseImpact *
    IMPORTANCE[importance] *
    playStyleFactor *
    defensiveStrengthFactor

  // OUT:
  // Opposing offense benefits relative to the baseline.
  //
  // RETURNING:
  // Opposing offense faces a stronger defense relative
  // to the baseline.

  const expectedHealthyShare =
    selection.status === 'returning' ? 1 : 0

  const adjustment =
    fullPotential *
    (historicalHealthyShare - expectedHealthyShare)

  return {
    position: selection.position,
    positionGroup: group,

    playerName: (selection.playerName ?? '').trim(),

    importance,
    status: selection.status,
    missedGames,

    historicalHealthySharePct:
      historicalHealthyShare * 100,

    fullPotentialPct:
      fullPotential * 100,

    playStyleFactor,
    defensiveStrengthFactor,

    adjustment,
    adjustmentPct: adjustment * 100
  }
}

// Combine individual effects with diminishing returns.
// Avoid treating every additional injured defender as
// a completely independent scoring adjustment.

function combinedMagnitude(impacts, direction) {
  const remaining = impacts.reduce((product, item) => {
    const individual = direction === 'increase'
      ? Math.max(0, item.adjustment)
      : Math.max(0, -item.adjustment)

    return product * (
      1 - clamp(individual, 0, 0.95)
    )
  }, 1)

  return 1 - remaining
}

// MAIN EXPORT
//
// First argument: team with the defensive injuries.
// Second argument: opposing offense that may benefit.
//
// Example:
//
// getDefensiveInjuryAdjustment('PHI', 'KC', [
//   {
//     position: 'EDGE1',
//     playerName: 'Example Defender',
//     importance: 'key',
//     status: 'out',
//     missedGames: 0
//   }
// ])
//
// An OUT defender generally produces a multiplier > 1
// for the opposing offense.
//
// This does not modify existing predictions until
// the combined game-conditions module uses it.

export function getDefensiveInjuryAdjustment(
  defenseTeamId,
  offenseTeamId,
  selections = []
) {
  const offense = getOffensivePlayMix(offenseTeamId)
  const defense = getDefensiveContext(defenseTeamId)

  const selected = Array.isArray(selections)
    ? selections
    : []

  const seenSlots = new Set()
  const seenNames = new Set()

  const impacts = []

  for (const item of selected) {
    if (
      !item ||
      !VALID_SLOTS.has(item.position) ||
      !['out', 'returning'].includes(item.status) ||
      seenSlots.has(item.position)
    ) {
      continue
    }

    // Prevent duplicate named defenders from being
    // counted under different defensive positions.
    //
    // Blank names are allowed because the UI does
    // not require a defender's identity.

    const normalizedName = (
      item.playerName ?? ''
    ).trim().toLowerCase()

    if (
      normalizedName &&
      seenNames.has(normalizedName)
    ) {
      continue
    }

    seenSlots.add(item.position)

    if (normalizedName) {
      seenNames.add(normalizedName)
    }

    impacts.push(
      calculateDefenderImpact(
        item,
        offense,
        defense
      )
    )
  }

  // Separate positive and negative adjustments
  // before applying conservative team-level caps.

  const increase = Math.min(
    combinedMagnitude(impacts, 'increase'),
    MAX_OPPONENT_SCORING_INCREASE
  )

  const decrease = Math.min(
    combinedMagnitude(impacts, 'decrease'),
    MAX_OPPONENT_SCORING_DECREASE
  )

  const adjustment = increase - decrease

  return {
    defenseTeamId,
    offenseTeamId,

    // Apply this to the OPPOSING team's scoring.
    opponentScoringMultiplier: 1 + adjustment,

    adjustmentPct: adjustment * 100,

    scoringIncreasePct: increase * 100,
    scoringDecreasePct: decrease * 100,

    selectedDefenders: impacts.length,

    appliedDefenders: impacts.filter(
      item => item.adjustment !== 0
    ).length,

    opponentPassSharePct:
      offense.passShare * 100,

    opponentRunSharePct:
      offense.runShare * 100,

    offenseSampleGames:
      offense.games,

    defenseSampleGames:
      defense.sampleGames,

    playMixSource:
      offense.source,

    impacts,

    experimental: true
  }
}
