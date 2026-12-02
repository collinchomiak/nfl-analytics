
import { getSkillPlayerContext } from './playerAvailability'

// NFL Analytics v1.3 — EXPERIMENTAL skill-position injury impact.
// Estimates scoring changes caused by manually selected RB/WR/TE
// absences or returns.
//
// This module does not modify predictions yet.
// Coefficients are experimental, not validated injury effects.
// Missing player-stat records do not prove an injury or absence.

const RECENCY_DECAY = 0.90
const SAMPLE_PRIOR_GAMES = 2

const MAX_TEAM_REDUCTION = 0.16
const MAX_TEAM_INCREASE = 0.12

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

const validNumber = value =>
  Number.isFinite(value) ? value : 0

function parseMissedGames(value) {
  if (
    value === '' ||
    value === null ||
    value === undefined
  ) {
    return null
  }

  const parsed = Number(value)

  return Number.isFinite(parsed) && parsed >= 0
    ? Math.trunc(parsed)
    : null
}

// Estimate how important a player is when contributing
// to this team's offense.
//
// A player with 30% of team targets has more potential
// impact than one with 5% of team targets.
//
// These are estimated scoring effects, not direct
// measurements of performance above replacement.

function healthyImpactPotential(context) {
  const targets = clamp(
    validNumber(context.targetShareWhenRecorded),
    0,
    0.70
  )

  const carries = clamp(
    validNumber(context.carryShareWhenRecorded),
    0,
    0.90
  )

  const initial = context.position === 'WR'
    ? 0.22 * targets
    : context.position === 'TE'
      ? 0.20 * targets
      : context.position === 'RB'
        ? 0.17 * carries + 0.13 * targets
        : 0

  const positionMaximum = context.position === 'RB'
    ? 0.09
    : context.position === 'WR'
      ? 0.075
      : 0.06

  // Small samples receive less influence.
  const recordedGames =
    context.withSelectedTeam.gamesWithRecordedStats

  const reliability = recordedGames /
    (recordedGames + SAMPLE_PRIOR_GAMES)

  return {
    estimatedImpact:
      Math.min(initial, positionMaximum) * reliability,

    targetShare: targets,
    carryShare: carries,
    reliability
  }
}

// Estimate how much of the team's current historical
// scoring already reflects this player's contribution.
//
// Every available team game contributes.
// Recent games have more weight.
//
// A recorded stat line is evidence of statistical
// contribution, not verified injury or roster status.

function historicalPresence(
  context,
  reportedMissedGames
) {
  const history = context.gameHistory ?? []

  if (history.length === 0) return null

  const missed = reportedMissedGames === null
    ? null
    : Math.min(
        reportedMissedGames,
        history.length
      )

  let totalWeight = 0
  let contributionWeight = 0

  history.forEach((game, index) => {
    const weight = RECENCY_DECAY ** index

    const manuallyConfirmedMissing =
      missed !== null && index < missed

    const contributed =
      game.hasRecordedStatLine &&
      !manuallyConfirmedMissing

    totalWeight += weight

    if (contributed) {
      contributionWeight += weight
    }
  })

  return {
    share: totalWeight > 0
      ? contributionWeight / totalWeight
      : 0,

    missedGames: missed,

    source: missed === null
      ? 'Recorded statistical participation; missed-game count unknown'
      : 'Recorded participation and manually supplied missed games'
  }
}

// Calculate the impact of one selected player.

function individualImpact(teamId, selection) {
  const { playerId, role, status } = selection

  const context = getSkillPlayerContext(
    teamId,
    playerId
  )

  if (
    !context ||
    !['WR', 'RB', 'TE'].includes(context.position)
  ) {
    return {
      playerId,
      role,
      status,
      applied: false,
      adjustmentPct: 0,
      reason: 'No matching skill-position player history'
    }
  }

  const recordedGames =
    context.withSelectedTeam.gamesWithRecordedStats

  if (recordedGames === 0) {
    return {
      playerId,
      role,
      status,
      playerName: context.name,
      applied: false,
      adjustmentPct: 0,
      reason: 'No recorded production with this team'
    }
  }

  const missedGames = parseMissedGames(
    selection.missedGames
  )

  const historical = historicalPresence(
    context,
    missedGames
  )

  const potential = healthyImpactPotential(context)

  if (!historical) {
    return {
      playerId,
      role,
      status,
      playerName: context.name,
      applied: false,
      adjustmentPct: 0,
      reason: 'No team game history'
    }
  }

  // OUT:
  // Compare zero expected current participation
  // against contribution already in the baseline.
  //
  // RETURNING:
  // Compare full expected current participation
  // against contribution already in the baseline.
  //
  // This avoids repeatedly applying the full
  // penalty for an extended absence.

  const currentPresence =
    status === 'returning' ? 1 : 0

  const participationChange =
    currentPresence - historical.share

  const adjustment =
    potential.estimatedImpact * participationChange

  return {
    playerId,
    playerName: context.name,
    position: context.position,
    role,
    status,
    applied: true,

    adjustmentPct: adjustment * 100,
    adjustment,

    healthyImpactPct:
      potential.estimatedImpact * 100,

    historicalPresencePct:
      historical.share * 100,

    missedGames: historical.missedGames,
    sampleGames: recordedGames,

    targetSharePct:
      potential.targetShare * 100,

    carrySharePct:
      potential.carryShare * 100,

    reliability: potential.reliability,
    evidence: historical.source
  }
}

// Combine player impacts with diminishing returns.
//
// A single player's adjustment is preserved.
// Additional selections have progressively less
// combined influence.

function combinedEffect(impacts, sign) {
  return 1 - impacts.reduce(
    (remaining, impact) => {
      const fraction = impact.adjustment ?? 0

      const contribution = sign === 'positive'
        ? Math.max(0, fraction)
        : Math.max(0, -fraction)

      return remaining * (
        1 - clamp(contribution, 0, 0.95)
      )
    },
    1
  )
}

// Main function.
//
// Example:
// getSkillInjuryAdjustment('KC', [
//   {
//     role: 'WR1',
//     playerId: 'some-player-id',
//     status: 'out',
//     missedGames: 0
//   },
//   {
//     role: 'RB1',
//     playerId: 'another-player-id',
//     status: 'returning',
//     missedGames: 4
//   }
// ])
//
// The resulting multiplier applies ONLY to the
// selected team's expected scoring.

export function getSkillInjuryAdjustment(
  teamId,
  selections = []
) {
  const seenPlayerIds = new Set()
  const impacts = []

  const selected = Array.isArray(selections)
    ? selections
    : []

  for (const item of selected) {
    if (
      !item?.playerId ||
      !['out', 'returning'].includes(item.status)
    ) {
      continue
    }

    // The same player can appear in multiple slots.
    // Never count that injury twice.
    if (seenPlayerIds.has(item.playerId)) {
      continue
    }

    seenPlayerIds.add(item.playerId)

    impacts.push(
      individualImpact(teamId, item)
    )
  }

  const applied = impacts.filter(
    item => item.applied
  )

  const reduction = Math.min(
    combinedEffect(applied, 'negative'),
    MAX_TEAM_REDUCTION
  )

  const increase = Math.min(
    combinedEffect(applied, 'positive'),
    MAX_TEAM_INCREASE
  )

  const adjustment = increase - reduction

  return {
    teamId,

    multiplier: 1 + adjustment,
    adjustmentPct: adjustment * 100,

    reductionPct: reduction * 100,
    increasePct: increase * 100,

    selectedPlayers: impacts.length,
    appliedPlayers: applied.length,

    impacts,

    experimental: true
  }
}
