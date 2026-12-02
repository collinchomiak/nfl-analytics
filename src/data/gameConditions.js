
import { getMatchupPrediction } from './matchupPredictions'
import { getSkillInjuryAdjustment } from './skillInjuryImpact'
import { getOffensiveLineAdjustment } from './offensiveLineImpact'
import { getDefensiveInjuryAdjustment } from './defensiveInjuryImpact'
import { getWeatherAdjustment } from './weatherImpact'

// NFL Analytics v1.3 — experimental game conditions.
// The active v1.2, experimental SOS, and QB predictions are unchanged.
// Only experimentalV13Personnel receives injury and weather adjustments.
// All impact coefficients are provisional and require historical validation.

const MAX_TEAM_POINTS = 60
const MIN_OFFENSIVE_PERSONNEL_MULTIPLIER = 0.80
const MAX_OFFENSIVE_PERSONNEL_MULTIPLIER = 1.15
const MIN_ALL_PERSONNEL_MULTIPLIER = 0.75
const MAX_ALL_PERSONNEL_MULTIPLIER = 1.25
const MIN_ALL_CONDITIONS_MULTIPLIER = 0.70
const MAX_ALL_CONDITIONS_MULTIPLIER = 1.25

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

const scoringPoints = (baseline, multiplier) =>
  clamp(baseline * multiplier, 0, MAX_TEAM_POINTS)

function classifyOutcome(awayId, homeId, awayPoints, homePoints) {
  const signedDifference = homePoints - awayPoints
  const pointDifference = Math.abs(signedDifference)

  const projectedWinner = signedDifference > 0
    ? homeId
    : signedDifference < 0
      ? awayId
      : [awayId, homeId].sort()[0]

  const modelEdge = pointDifference >= 10
    ? 'Strong Model Edge'
    : pointDifference >= 5
      ? 'Moderate Model Edge'
      : pointDifference >= 2
        ? 'Slight Model Edge'
        : 'Very Slight Model Edge'

  return { projectedWinner, modelEdge, pointDifference }
}

// options = {
//   awayQuarterbackId: null,
//   homeQuarterbackId: null,
//   awayInjuries: [],             // Away WR / RB / TE
//   homeInjuries: [],             // Home WR / RB / TE
//   awayOffensiveLine: [],        // Away OL
//   homeOffensiveLine: [],        // Home OL
//   awayDefensiveInjuries: [],    // Away defenders: affects HOME scoring
//   homeDefensiveInjuries: [],    // Home defenders: affects AWAY scoring
//   gameWeather: {}              // Shared weather: affects BOTH offenses
// }

export function getConditionsMatchupPrediction(
  awayId,
  homeId,
  neutralSite = false,
  options = {}
) {
  const prediction = getMatchupPrediction(
    awayId,
    homeId,
    neutralSite,
    {
      awayQuarterbackId: options?.awayQuarterbackId ?? null,
      homeQuarterbackId: options?.homeQuarterbackId ?? null
    }
  )

  if (!prediction) return null

  const qbPrediction = prediction.experimentalV13QB

  if (!qbPrediction) {
    return {
      ...prediction,
      experimentalV13Personnel: null
    }
  }

  // An offense's own skill and line absences affect its own scoring.
  const awayInjuries = getSkillInjuryAdjustment(
    awayId,
    options?.awayInjuries ?? []
  )
  const homeInjuries = getSkillInjuryAdjustment(
    homeId,
    options?.homeInjuries ?? []
  )

  const awayOffensiveLine = getOffensiveLineAdjustment(
    awayId,
    homeId,
    options?.awayOffensiveLine ?? []
  )
  const homeOffensiveLine = getOffensiveLineAdjustment(
    homeId,
    awayId,
    options?.homeOffensiveLine ?? []
  )

  // A defense's absences affect the OPPOSING offense's scoring.
  const awayDefensiveInjuries = getDefensiveInjuryAdjustment(
    awayId,
    homeId,
    options?.awayDefensiveInjuries ?? []
  )
  const homeDefensiveInjuries = getDefensiveInjuryAdjustment(
    homeId,
    awayId,
    options?.homeDefensiveInjuries ?? []
  )

  // Both teams share weather, but each has its own pass/run exposure.
  const gameWeather = options?.gameWeather ?? {}
  const awayWeather = getWeatherAdjustment(awayId, gameWeather)
  const homeWeather = getWeatherAdjustment(homeId, gameWeather)

  const qbAwayPoints = qbPrediction.internalExpectedPoints.away
  const qbHomePoints = qbPrediction.internalExpectedPoints.home

  // Stage 1: skill positions only.
  const skillOnlyAwayPoints = scoringPoints(
    qbAwayPoints,
    awayInjuries.multiplier
  )
  const skillOnlyHomePoints = scoringPoints(
    qbHomePoints,
    homeInjuries.multiplier
  )

  // Stage 2: skill positions + offensive line.
  const awayPersonnelMultiplier = clamp(
    awayInjuries.multiplier * awayOffensiveLine.multiplier,
    MIN_OFFENSIVE_PERSONNEL_MULTIPLIER,
    MAX_OFFENSIVE_PERSONNEL_MULTIPLIER
  )
  const homePersonnelMultiplier = clamp(
    homeInjuries.multiplier * homeOffensiveLine.multiplier,
    MIN_OFFENSIVE_PERSONNEL_MULTIPLIER,
    MAX_OFFENSIVE_PERSONNEL_MULTIPLIER
  )

  const offenseOnlyAwayPoints = scoringPoints(
    qbAwayPoints,
    awayPersonnelMultiplier
  )
  const offenseOnlyHomePoints = scoringPoints(
    qbHomePoints,
    homePersonnelMultiplier
  )

  // Stage 3: also account for the opposing defense's availability.
  // Home defense changes AWAY offense; away defense changes HOME offense.
  const awayCombinedMultiplier = clamp(
    awayPersonnelMultiplier *
      homeDefensiveInjuries.opponentScoringMultiplier,
    MIN_ALL_PERSONNEL_MULTIPLIER,
    MAX_ALL_PERSONNEL_MULTIPLIER
  )
  const homeCombinedMultiplier = clamp(
    homePersonnelMultiplier *
      awayDefensiveInjuries.opponentScoringMultiplier,
    MIN_ALL_PERSONNEL_MULTIPLIER,
    MAX_ALL_PERSONNEL_MULTIPLIER
  )

  const personnelOnlyAwayPoints = scoringPoints(
    qbAwayPoints,
    awayCombinedMultiplier
  )
  const personnelOnlyHomePoints = scoringPoints(
    qbHomePoints,
    homeCombinedMultiplier
  )

  // Stage 4: apply team-specific severe-weather penalties AFTER injuries.
  // This stage has a separate combined-conditions cap, and does not alter
  // the three pre-personnel predictions or earlier attribution stages.
  const awayFinalMultiplier = clamp(
    awayCombinedMultiplier * awayWeather.multiplier,
    MIN_ALL_CONDITIONS_MULTIPLIER,
    MAX_ALL_CONDITIONS_MULTIPLIER
  )
  const homeFinalMultiplier = clamp(
    homeCombinedMultiplier * homeWeather.multiplier,
    MIN_ALL_CONDITIONS_MULTIPLIER,
    MAX_ALL_CONDITIONS_MULTIPLIER
  )

  const awayPoints = scoringPoints(qbAwayPoints, awayFinalMultiplier)
  const homePoints = scoringPoints(qbHomePoints, homeFinalMultiplier)

  const skillOnlyTotal = skillOnlyAwayPoints + skillOnlyHomePoints
  const offenseOnlyTotal = offenseOnlyAwayPoints + offenseOnlyHomePoints
  const personnelOnlyTotal = personnelOnlyAwayPoints + personnelOnlyHomePoints
  const finalTotal = awayPoints + homePoints

  const experimentalV13Personnel = {
    ...classifyOutcome(awayId, homeId, awayPoints, homePoints),

    projectedTotal: finalTotal,
    internalExpectedPoints: { away: awayPoints, home: homePoints },

    modelDetails: {
      awayQB: qbPrediction.modelDetails?.awayQB ?? null,
      homeQB: qbPrediction.modelDetails?.homeQB ?? null,

      awayInjuries,
      homeInjuries,
      awayOffensiveLine,
      homeOffensiveLine,
      awayDefensiveInjuries,
      homeDefensiveInjuries,
      awayWeather,
      homeWeather,

      awayPersonnelMultiplier,
      homePersonnelMultiplier,
      awayCombinedMultiplier,
      homeCombinedMultiplier,
      awayFinalMultiplier,
      homeFinalMultiplier,

      qbBaselineTotal: qbPrediction.projectedTotal,
      skillOnlyTotal,
      offenseOnlyTotal,
      personnelOnlyTotal,

      // Keep injury-only attribution separate from weather.
      injuryAdjustmentToQB:
        personnelOnlyTotal - qbPrediction.projectedTotal,
      conditionsAdjustmentToQB:
        finalTotal - qbPrediction.projectedTotal,

      awayInjuryPointChange:
        skillOnlyAwayPoints - qbAwayPoints,
      homeInjuryPointChange:
        skillOnlyHomePoints - qbHomePoints,

      awayLinePointChange:
        offenseOnlyAwayPoints - skillOnlyAwayPoints,
      homeLinePointChange:
        offenseOnlyHomePoints - skillOnlyHomePoints,
      offensiveLineAdjustmentToSkill:
        offenseOnlyTotal - skillOnlyTotal,

      // Naming follows the offense whose points changed.
      awayOffenseOpponentDefensePointChange:
        personnelOnlyAwayPoints - offenseOnlyAwayPoints,
      homeOffenseOpponentDefensePointChange:
        personnelOnlyHomePoints - offenseOnlyHomePoints,
      defensiveAdjustmentToOffense:
        personnelOnlyTotal - offenseOnlyTotal,

      awayWeatherPointChange:
        awayPoints - personnelOnlyAwayPoints,
      homeWeatherPointChange:
        homePoints - personnelOnlyHomePoints,
      weatherAdjustmentToPersonnel:
        finalTotal - personnelOnlyTotal
    }
  }

  return {
    ...prediction,
    experimentalV13Personnel
  }
}
