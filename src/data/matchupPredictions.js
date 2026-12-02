
import {
  getTeamScoring,
  leagueScoring
} from './teamScoring'

import {
  getTeamStats,
  getPlayersForTeam
} from './nflCalculations'

import {
  leagueAverages,
  getLeagueAdjustedAdvantage
} from './leagueAverages'

import {
  getOpponentAdjustedExpectedPoints
} from './opponentAdjustedScoring'

import {
  getQuarterbackContext,
  getSuggestedQuarterback
} from './quarterbackContext'

// NFL Analytics v1.3 research integration.
// v1.2 remains the active dashboard prediction.
// Opponent-adjusted and QB-adjusted predictions
// are returned separately as experimental results.

// --------------------------------------------------
// MODEL SETTINGS
// --------------------------------------------------

const MIN_GAMES = 3
const MAX_TEAM_POINTS = 60

const LEAGUE_ADJUSTED_WEIGHT = 0.75
const ARITHMETIC_WEIGHT = 0.25

const PASSING_WEIGHT = 0.65
const RUSHING_WEIGHT = 0.35

const YARDAGE_SENSITIVITY = 0.12
const MAX_YARDAGE_ADJUSTMENT = 0.08

const LOCATION_PRIOR_GAMES = 18
const MIN_LOCATION_FACTOR = 0.90
const MAX_LOCATION_FACTOR = 1.10

// Experimental QB personnel settings (NOT calibrated yet).
// No fixed backup/third-string penalty; the selected QB is compared
// with the passing efficiency already embedded in the team's data.
const QB_RECENCY_DECAY = 0.90
const QB_PRIOR_ATTEMPTS = 100
const QB_YARDS_PER_TD = 20
const QB_YARDS_PER_INTERCEPTION = 45
const QB_POINT_SENSITIVITY = 0.55
const MAX_QB_POINT_ADJUSTMENT = 0.10
const QB_EXTERNAL_WEIGHT = 0.5
const QB_EXTERNAL_ATTEMPTS_WITH_TEAM = 60
const QB_EXTERNAL_ATTEMPTS_NEW_TEAM = 125

// Keep diagnostics on while comparing models.
const DEBUG_PREDICTIONS = true

// --------------------------------------------------
// UTILITIES
// --------------------------------------------------

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

const round = value =>
  Number.isFinite(value)
    ? Number(value.toFixed(3))
    : value

// --------------------------------------------------
// V1.2 SCORING BASELINE
// --------------------------------------------------

function expectedPoints(offenseId, defenseId) {
  const offense = getTeamScoring(offenseId)
  const defense = getTeamScoring(defenseId)

  const leaguePPG =
    leagueScoring.pointsPerTeamPerGame

  if (
    !offense ||
    !defense ||
    offense.gamesPlayed < MIN_GAMES ||
    defense.gamesPlayed < MIN_GAMES ||
    !Number.isFinite(leaguePPG) ||
    leaguePPG <= 0
  ) {
    return null
  }

  const offensePPG = offense.pointsPerGame
  const defenseAllowed =
    defense.pointsAllowedPerGame

  if (
    !Number.isFinite(offensePPG) ||
    !Number.isFinite(defenseAllowed)
  ) {
    return null
  }

  const leagueAdjusted =
    (offensePPG * defenseAllowed) / leaguePPG

  const midpoint =
    (offensePPG + defenseAllowed) / 2

  const blended =
    leagueAdjusted * LEAGUE_ADJUSTED_WEIGHT +
    midpoint * ARITHMETIC_WEIGHT

  return clamp(blended, 0, MAX_TEAM_POINTS)
}

// --------------------------------------------------
// PASSING AND RUSHING MATCHUP ADJUSTMENT
// --------------------------------------------------

function yardageMatchupAdjustment(
  offenseId,
  defenseId
) {
  const offense = getTeamStats(offenseId)
  const defense = getTeamStats(defenseId)

  const neutralResult = {
    multiplier: 1,
    passingAdvantage: null,
    rushingAdvantage: null,
    combinedAdvantage: 0,
    adjustment: 0
  }

  if (
    !offense ||
    !defense ||
    offense.gamesPlayed < MIN_GAMES ||
    defense.gamesPlayed < MIN_GAMES
  ) {
    return neutralResult
  }

  const passingLeagueAverage =
    leagueAverages.passing

  const rushingLeagueAverage =
    leagueAverages.rushing

  if (
    !Number.isFinite(passingLeagueAverage) ||
    !Number.isFinite(rushingLeagueAverage) ||
    passingLeagueAverage <= 0 ||
    rushingLeagueAverage <= 0
  ) {
    return neutralResult
  }

  const passing = getLeagueAdjustedAdvantage(
    offense.passing,
    defense.passAllowed,
    passingLeagueAverage
  )

  const rushing = getLeagueAdjustedAdvantage(
    offense.rushing,
    defense.rushAllowed,
    rushingLeagueAverage
  )

  if (
    !passing ||
    !rushing ||
    !Number.isFinite(passing.advantage) ||
    !Number.isFinite(rushing.advantage)
  ) {
    return neutralResult
  }

  const passingAdvantage =
    passing.advantage / 100

  const rushingAdvantage =
    rushing.advantage / 100

  const combinedAdvantage =
    passingAdvantage * PASSING_WEIGHT +
    rushingAdvantage * RUSHING_WEIGHT

  const adjustment = clamp(
    combinedAdvantage * YARDAGE_SENSITIVITY,
    -MAX_YARDAGE_ADJUSTMENT,
    MAX_YARDAGE_ADJUSTMENT
  )

  return {
    multiplier: 1 + adjustment,
    passingAdvantage,
    rushingAdvantage,
    combinedAdvantage,
    adjustment
  }
}

// --------------------------------------------------
// HOME / AWAY ADJUSTMENTS
// --------------------------------------------------

function adjustedLocationFactor(
  locationAverage,
  overallAverage,
  locationGames
) {
  if (
    !Number.isFinite(locationAverage) ||
    !Number.isFinite(overallAverage) ||
    !Number.isFinite(locationGames) ||
    locationGames <= 0 ||
    overallAverage <= 0
  ) {
    return 1
  }

  const rawFactor =
    locationAverage / overallAverage

  const weight =
    locationGames /
    (locationGames + LOCATION_PRIOR_GAMES)

  const adjustedFactor =
    1 + weight * (rawFactor - 1)

  return clamp(
    adjustedFactor,
    MIN_LOCATION_FACTOR,
    MAX_LOCATION_FACTOR
  )
}

function locationMultiplier(
  offense,
  defense,
  offenseLocation,
  defenseLocation
) {
  const offenseStats = offense[offenseLocation]
  const defenseStats = defense[defenseLocation]

  if (!offenseStats || !defenseStats) {
    return 1
  }

  const offenseFactor = adjustedLocationFactor(
    offenseStats.pointsPerGame,
    offense.pointsPerGame,
    offenseStats.gamesPlayed
  )

  const defenseFactor = adjustedLocationFactor(
    defenseStats.pointsAllowedPerGame,
    defense.pointsAllowedPerGame,
    defenseStats.gamesPlayed
  )

  return Math.sqrt(
    offenseFactor * defenseFactor
  )
}

// --------------------------------------------------
// EXPERIMENTAL V1.3 WINNER CLASSIFICATION
// --------------------------------------------------

function classifyProjectedOutcome(
  awayId,
  homeId,
  awayExpected,
  homeExpected
) {
  const signedDifference = homeExpected - awayExpected
  const difference = Math.abs(signedDifference)

  const projectedWinner = signedDifference > 0
    ? homeId
    : signedDifference < 0
      ? awayId
      : [awayId, homeId].sort()[0]

  let modelEdge = 'Very Slight Model Edge'

  if (difference >= 10) {
    modelEdge = 'Strong Model Edge'
  } else if (difference >= 5) {
    modelEdge = 'Moderate Model Edge'
  } else if (difference >= 2) {
    modelEdge = 'Slight Model Edge'
  }

  return {
    projectedWinner,
    modelEdge,
    pointDifference: difference
  }
}

// --------------------------------------------------
// EXPERIMENTAL STARTING-QB ADJUSTMENT
// --------------------------------------------------

// Adjusted passing yards per attempt (AY/A) is a simple proxy for
// passing efficiency. It does not measure sacks, rushing, scheme,
// opponent strength, or true QB value. Numerical coefficients here
// are exploratory and need prospective/historical validation.

function passingValue({
  passingYards,
  passingTDs,
  interceptions
}) {
  return passingYards +
    QB_YARDS_PER_TD * passingTDs -
    QB_YARDS_PER_INTERCEPTION * interceptions
}

function quarterbackScoringAdjustment(
  teamId,
  requestedId = null
) {
  const quarterbackId =
    requestedId ?? getSuggestedQuarterback(teamId)

  const context = quarterbackId
    ? getQuarterbackContext(teamId, quarterbackId)
    : null

  const unchanged = reason => ({
    quarterbackId,
    quarterbackName: context?.quarterbackName ?? null,
    multiplier: 1,
    adjustmentPct: 0,
    reason,
    teamEfficiency: null,
    selectedEfficiency: null,
    recencyWeightedPassingShare:
      context?.recencyWeightedPassingAttemptShare ?? null,
    selectedTeamGames: context?.withSelectedTeam.games ?? 0,
    selectedSeasonGames: context?.fullSeason.games ?? 0,
    primaryPasserStreak:
      context?.currentPrimaryPasserStreak ?? 0
  })

  if (!context) {
    return unchanged('No QB data for selection')
  }

  const teamRows = getPlayersForTeam(teamId)

  const gameWeights = new Map(
    context.gameDetails.map((game, index) => [
      game.gameId,
      QB_RECENCY_DECAY ** index
    ])
  )

  // Team passing baseline: ALL QB passing attempts from every
  // recorded team game, weighted by recency. The selected QB's
  // existing games are ALREADY included in this comparison.

  let teamAttempts = 0
  let teamValue = 0
  let selectedTeamAttempts = 0
  let selectedTeamValue = 0
  let rushingAttempts = 0

  for (const row of teamRows) {
    const weight = gameWeights.get(row.game_id)

    if (weight === undefined) continue

    rushingAttempts +=
      (Number(row.carries) || 0) * weight

    if (row.position === 'QB') {
      const attempts = Number(row.attempts) || 0

      if (attempts <= 0) continue

      const value = passingValue({
        passingYards:
          Number(row.passing_yards) || 0,

        passingTDs:
          Number(row.passing_tds) || 0,

        interceptions:
          Number(row.passing_interceptions) || 0
      })

      teamAttempts += attempts * weight
      teamValue += value * weight

      if (row.player_id === quarterbackId) {
        selectedTeamAttempts += attempts * weight
        selectedTeamValue += value * weight
      }
    }
  }

  if (teamAttempts <= 0) {
    return unchanged('No team QB passing attempts')
  }

  const teamEfficiency = teamValue / teamAttempts

  if (
    !Number.isFinite(teamEfficiency) ||
    teamEfficiency <= 0
  ) {
    return unchanged('Insufficient passing baseline')
  }

  // If the QB was traded, include a limited sample of
  // his performance with other teams. This helps new
  // arrivals without letting the previous scheme dominate
  // observed games for his current team.

  const full = context.fullSeason
  const withTeam = context.withSelectedTeam

  const otherAttempts = Math.max(
    0,
    full.attempts - withTeam.attempts
  )

  const otherValue =
    passingValue(full) - passingValue(withTeam)

  const maxExternal = selectedTeamAttempts > 0
    ? QB_EXTERNAL_ATTEMPTS_WITH_TEAM
    : QB_EXTERNAL_ATTEMPTS_NEW_TEAM

  const externalEquivalentAttempts = Math.min(
    otherAttempts,
    maxExternal
  ) * QB_EXTERNAL_WEIGHT

  const externalScale = otherAttempts > 0
    ? externalEquivalentAttempts / otherAttempts
    : 0

  const selectedAttempts =
    selectedTeamAttempts + externalEquivalentAttempts

  if (selectedAttempts < 1) {
    return unchanged(
      'No QB passing sample; no penalty assumed'
    )
  }

  const selectedEfficiency = (
    selectedTeamValue + otherValue * externalScale
  ) / selectedAttempts

  if (!Number.isFinite(selectedEfficiency)) {
    return unchanged('Invalid QB efficiency data')
  }

  // Shrink small samples toward the team's own baseline
  // rather than imposing an automatic backup penalty.

  const reliability = selectedAttempts /
    (selectedAttempts + QB_PRIOR_ATTEMPTS)

  const relativeEfficiency = clamp(
    (selectedEfficiency - teamEfficiency) /
      Math.max(5, Math.abs(teamEfficiency)),
    -0.45,
    0.45
  )

  // Passing attempts / (passing + rushing attempts)
  // is a play-mix proxy, not an exact pass rate.

  const passingShare = clamp(
    teamAttempts / (teamAttempts + rushingAttempts),
    0.30,
    0.75
  )

  const adjustment = clamp(
    relativeEfficiency *
      reliability *
      passingShare *
      QB_POINT_SENSITIVITY,
    -MAX_QB_POINT_ADJUSTMENT,
    MAX_QB_POINT_ADJUSTMENT
  )

  return {
    quarterbackId,
    quarterbackName: context.quarterbackName,

    multiplier: 1 + adjustment,
    adjustmentPct: adjustment * 100,

    reason:
      'Estimated from relative QB passing efficiency',

    teamEfficiency,
    selectedEfficiency,
    reliability,
    passingShare,

    selectedTeamGames: withTeam.games,
    selectedSeasonGames: full.games,

    primaryPasserStreak:
      context.currentPrimaryPasserStreak,

    recencyWeightedPassingShare:
      context.recencyWeightedPassingAttemptShare
  }
}

// --------------------------------------------------
// COMPLETE MATCHUP PREDICTION
// --------------------------------------------------

export function getMatchupPrediction(
  awayId,
  homeId,
  neutralSite = false,
  quarterbackSelections = {}
) {
  if (
    !awayId ||
    !homeId ||
    awayId === homeId
  ) {
    return null
  }

  const awayScoring = getTeamScoring(awayId)
  const homeScoring = getTeamScoring(homeId)

  if (!awayScoring || !homeScoring) {
    return null
  }

  // 1. Original v1.2 scoring baselines.

  const awayBaseline = expectedPoints(
    awayId,
    homeId
  )

  const homeBaseline = expectedPoints(
    homeId,
    awayId
  )

  if (
    awayBaseline === null ||
    homeBaseline === null
  ) {
    return null
  }

  // 2. Passing/rushing adjustments.

  const awayYardage = yardageMatchupAdjustment(
    awayId,
    homeId
  )

  const homeYardage = yardageMatchupAdjustment(
    homeId,
    awayId
  )

  // 3. Location adjustments.

  const awayMultiplier = neutralSite
    ? 1
    : locationMultiplier(
        awayScoring,
        homeScoring,
        'away',
        'home'
      )

  const homeMultiplier = neutralSite
    ? 1
    : locationMultiplier(
        homeScoring,
        awayScoring,
        'home',
        'away'
      )

  // 4. Original v1.2 expected scoring.

  const awayAfterYardage =
    awayBaseline * awayYardage.multiplier

  const homeAfterYardage =
    homeBaseline * homeYardage.multiplier

  const awayAfterLocation =
    awayBaseline * awayMultiplier

  const homeAfterLocation =
    homeBaseline * homeMultiplier

  const awayExpected = clamp(
    awayAfterYardage * awayMultiplier,
    0,
    MAX_TEAM_POINTS
  )

  const homeExpected = clamp(
    homeAfterYardage * homeMultiplier,
    0,
    MAX_TEAM_POINTS
  )

  const totalPoints =
    awayExpected + homeExpected

  // 5. Experimental opponent-adjusted prediction.
  //
  // Only the scoring baseline changes.
  // Passing, rushing and location adjustments
  // are identical to v1.2.
  //
  // If insufficient data exists, the v1.2
  // prediction remains available.

  const awayOpponentAdjusted =
    getOpponentAdjustedExpectedPoints(awayId, homeId)

  const homeOpponentAdjusted =
    getOpponentAdjustedExpectedPoints(homeId, awayId)

  let experimentalV13 = null

  if (awayOpponentAdjusted && homeOpponentAdjusted) {
    const adjustedAwayExpected = clamp(
      awayOpponentAdjusted.expectedPoints *
        awayYardage.multiplier *
        awayMultiplier,
      0,
      MAX_TEAM_POINTS
    )

    const adjustedHomeExpected = clamp(
      homeOpponentAdjusted.expectedPoints *
        homeYardage.multiplier *
        homeMultiplier,
      0,
      MAX_TEAM_POINTS
    )

    const outcome = classifyProjectedOutcome(
      awayId,
      homeId,
      adjustedAwayExpected,
      adjustedHomeExpected
    )

    experimentalV13 = {
      ...outcome,

      projectedTotal:
        adjustedAwayExpected + adjustedHomeExpected,

      internalExpectedPoints: {
        away: adjustedAwayExpected,
        home: adjustedHomeExpected
      },

      modelDetails: {
        awayBaseline:
          awayOpponentAdjusted.expectedPoints,

        homeBaseline:
          homeOpponentAdjusted.expectedPoints,

        awayOffenseFactor:
          awayOpponentAdjusted.offenseFactor,

        homeOffenseFactor:
          homeOpponentAdjusted.offenseFactor,

        awayOpponentDefenseFactor:
          awayOpponentAdjusted.defenseFactor,

        homeOpponentDefenseFactor:
          homeOpponentAdjusted.defenseFactor,

        leaguePPG:
          awayOpponentAdjusted.leaguePPG,

        awayYardageMultiplier:
          awayYardage.multiplier,

        homeYardageMultiplier:
          homeYardage.multiplier,

        awayLocationMultiplier: awayMultiplier,
        homeLocationMultiplier: homeMultiplier
      }
    }
  }

  // 6. Experimental QB personnel prediction.
  // v1.2 and v1.3 SOS are NEVER modified by QB selections.
  // The selector will pass these player IDs in a subsequent UI edit.

  let experimentalV13QB = null

  if (experimentalV13) {
    const awayQB = quarterbackScoringAdjustment(
      awayId,
      quarterbackSelections?.awayQuarterbackId ?? null
    )

    const homeQB = quarterbackScoringAdjustment(
      homeId,
      quarterbackSelections?.homeQuarterbackId ?? null
    )

    const qbAwayExpected = clamp(
      experimentalV13.internalExpectedPoints.away *
        awayQB.multiplier,
      0,
      MAX_TEAM_POINTS
    )

    const qbHomeExpected = clamp(
      experimentalV13.internalExpectedPoints.home *
        homeQB.multiplier,
      0,
      MAX_TEAM_POINTS
    )

    experimentalV13QB = {
      ...classifyProjectedOutcome(
        awayId,
        homeId,
        qbAwayExpected,
        qbHomeExpected
      ),

      projectedTotal:
        qbAwayExpected + qbHomeExpected,

      internalExpectedPoints: {
        away: qbAwayExpected,
        home: qbHomeExpected
      },

      modelDetails: {
        awayQB,
        homeQB,

        qbAdjustmentToSOS:
          qbAwayExpected +
          qbHomeExpected -
          experimentalV13.projectedTotal
      }
    }
  }

  // --------------------------------------------------
  // DIAGNOSTIC LOGGING
  // --------------------------------------------------

  if (DEBUG_PREDICTIONS) {
    const baselineTotal =
      awayBaseline + homeBaseline

    const yardageOnlyTotal =
      clamp(awayAfterYardage, 0, MAX_TEAM_POINTS) +
      clamp(homeAfterYardage, 0, MAX_TEAM_POINTS)

    const locationOnlyTotal =
      clamp(awayAfterLocation, 0, MAX_TEAM_POINTS) +
      clamp(homeAfterLocation, 0, MAX_TEAM_POINTS)

    console.group(
      `🏈 NFL Analytics: ${awayId} @ ${homeId}` +
      (neutralSite ? ' (Neutral Site)' : '')
    )

    console.table({
      'Away v1.2 scoring baseline': {
        points: round(awayBaseline)
      },

      'Home v1.2 scoring baseline': {
        points: round(homeBaseline)
      },

      'Baseline combined total': {
        points: round(baselineTotal)
      },

      'Passing/rushing only total': {
        points: round(yardageOnlyTotal)
      },

      'Home/away only total': {
        points: round(locationOnlyTotal)
      },

      'Final v1.2 total': {
        points: round(totalPoints)
      }
    })

    console.table({
      away: {
        offensePPG:
          round(awayScoring.pointsPerGame),

        opponentAllowedPPG: round(
          homeScoring.pointsAllowedPerGame
        ),

        baseline: round(awayBaseline),

        passingAdvantagePct: round(
          awayYardage.passingAdvantage === null
            ? null
            : awayYardage.passingAdvantage * 100
        ),

        rushingAdvantagePct: round(
          awayYardage.rushingAdvantage === null
            ? null
            : awayYardage.rushingAdvantage * 100
        ),

        yardageMultiplier: round(
          awayYardage.multiplier
        ),

        locationMultiplier:
          round(awayMultiplier),

        expectedPoints:
          round(awayExpected)
      },

      home: {
        offensePPG:
          round(homeScoring.pointsPerGame),

        opponentAllowedPPG: round(
          awayScoring.pointsAllowedPerGame
        ),

        baseline: round(homeBaseline),

        passingAdvantagePct: round(
          homeYardage.passingAdvantage === null
            ? null
            : homeYardage.passingAdvantage * 100
        ),

        rushingAdvantagePct: round(
          homeYardage.rushingAdvantage === null
            ? null
            : homeYardage.rushingAdvantage * 100
        ),

        yardageMultiplier: round(
          homeYardage.multiplier
        ),

        locationMultiplier:
          round(homeMultiplier),

        expectedPoints:
          round(homeExpected)
      }
    })

    if (experimentalV13) {
      console.table({
        'v1.2 active': {
          winner: classifyProjectedOutcome(
            awayId,
            homeId,
            awayExpected,
            homeExpected
          ).projectedWinner,

          total: round(totalPoints)
        },

        'v1.3 SOS experiment': {
          winner: experimentalV13.projectedWinner,

          total: round(
            experimentalV13.projectedTotal
          )
        },

        'v1.3 minus v1.2': {
          winner: '—',

          total: round(
            experimentalV13.projectedTotal -
            totalPoints
          )
        },

        'v1.3 with selected QBs': {
          winner:
            experimentalV13QB?.projectedWinner ?? '—',

          total: round(
            experimentalV13QB?.projectedTotal ?? null
          )
        }
      })

      if (experimentalV13QB) {
        console.table({
          awayQB:
            experimentalV13QB.modelDetails.awayQB,

          homeQB:
            experimentalV13QB.modelDetails.homeQB
        })
      }
    }

    console.groupEnd()
  }

  // --------------------------------------------------
  // ORIGINAL V1.2 WINNER AND SCORING SEPARATION
  // --------------------------------------------------

  const signedDifference =
    homeExpected - awayExpected

  const difference =
    Math.abs(signedDifference)

  const winner =
    signedDifference > 0
      ? homeId
      : signedDifference < 0
        ? awayId
        : [awayId, homeId].sort()[0]

  let modelEdge = 'Very Slight Model Edge'

  if (difference >= 10) {
    modelEdge = 'Strong Model Edge'
  } else if (difference >= 5) {
    modelEdge = 'Moderate Model Edge'
  } else if (difference >= 2) {
    modelEdge = 'Slight Model Edge'
  }

  return {
    awayTeam: awayId,
    homeTeam: homeId,
    neutralSite,

    // The dashboard still reads these v1.2 fields.
    projectedWinner: winner,
    modelEdge,

    projectedTotal: totalPoints,
    pointDifference: difference,

    // Experimental results are kept separate from active v1.2.
    experimentalV13,
    experimentalV13QB,

    internalExpectedPoints: {
      away: awayExpected,
      home: homeExpected
    },

    modelDetails: {
      awayBaseline,
      homeBaseline,

      baselineTotal:
        awayBaseline + homeBaseline,

      yardageOnlyTotal:
        clamp(awayAfterYardage, 0, MAX_TEAM_POINTS) +
        clamp(homeAfterYardage, 0, MAX_TEAM_POINTS),

      locationOnlyTotal:
        clamp(awayAfterLocation, 0, MAX_TEAM_POINTS) +
        clamp(homeAfterLocation, 0, MAX_TEAM_POINTS),

      awayYardageMultiplier:
        awayYardage.multiplier,

      homeYardageMultiplier:
        homeYardage.multiplier,

      awayPassingAdvantage:
        awayYardage.passingAdvantage,

      homePassingAdvantage:
        homeYardage.passingAdvantage,

      awayRushingAdvantage:
        awayYardage.rushingAdvantage,

      homeRushingAdvantage:
        homeYardage.rushingAdvantage,

      awayLocationMultiplier: awayMultiplier,
      homeLocationMultiplier: homeMultiplier,

      awayGames: awayScoring.gamesPlayed,
      homeGames: homeScoring.gamesPlayed,

      leaguePPG:
        leagueScoring.pointsPerTeamPerGame,

      leagueAdjustedWeight:
        LEAGUE_ADJUSTED_WEIGHT,

      arithmeticWeight:
        ARITHMETIC_WEIGHT,

      passingWeight: PASSING_WEIGHT,
      rushingWeight: RUSHING_WEIGHT,

      yardageSensitivity:
        YARDAGE_SENSITIVITY,

      locationPriorGames:
        LOCATION_PRIOR_GAMES
    }
  }
}
