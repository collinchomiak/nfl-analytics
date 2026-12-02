
import teamScores2026 from './teamScores2026.json'

// NFL Analytics v1.3 — opponent-adjusted scoring research module.
// This is independent of matchupPredictions.js so v1.2 stays unchanged.
// A higher offense factor means stronger scoring offense.
// A higher defense factor means a MORE permissive scoring defense.

const PRIOR_GAMES = 5
const ITERATIONS = 20
const DAMPING = 0.5
const MIN_FACTOR = 0.55
const MAX_FACTOR = 1.6
const MIN_GAMES = 3

const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, value))

// Cache by cutoff week, since matchup screens may request many teams.
const ratingsCache = new Map()

function getAllTeamIds() {
  return [...new Set(
    (teamScores2026.games ?? []).flatMap(game => [
      game.awayTeam,
      game.homeTeam
    ])
  )].filter(Boolean).sort()
}

function getCompletedGames(beforeWeek) {
  return (teamScores2026.games ?? []).filter(game =>
    typeof game.awayTeam === 'string' &&
    typeof game.homeTeam === 'string' &&
    game.awayTeam !== game.homeTeam &&
    Number.isInteger(game.awayScore) &&
    Number.isInteger(game.homeScore) &&
    game.awayScore >= 0 &&
    game.homeScore >= 0 &&
    Number.isInteger(game.week) &&
    (beforeWeek === null || game.week < beforeWeek)
  )
}

/**
 * Ratings use completed games in this season, optionally excluding
 * games in and after `beforeWeek` for week-level backtests.
 *
 * offenseFactor > 1: above-average scoring offense, schedule-adjusted.
 * defenseFactor < 1: better-than-average scoring defense, adjusted.
 * Opponent strength is inferred iteratively rather than fixed from raw PPG.
 */
export function getOpponentAdjustedRatings({ beforeWeek = null } = {}) {
  if (
    beforeWeek !== null &&
    (!Number.isInteger(beforeWeek) || beforeWeek < 1)
  ) {
    throw new Error('beforeWeek must be a positive integer or null')
  }

  const cacheKey = beforeWeek ?? 'current'
  if (ratingsCache.has(cacheKey)) {
    return ratingsCache.get(cacheKey)
  }

  const games = getCompletedGames(beforeWeek)
  const teamIds = getAllTeamIds()

  const totalScored = games.reduce(
    (sum, game) => sum + game.awayScore + game.homeScore,
    0
  )

  const leaguePPG = games.length
    ? totalScored / (2 * games.length)
    : null

  const logs = Object.fromEntries(
    teamIds.map(id => [id, []])
  )

  for (const game of games) {
    logs[game.awayTeam].push({
      opponent: game.homeTeam,
      scored: game.awayScore,
      allowed: game.homeScore
    })

    logs[game.homeTeam].push({
      opponent: game.awayTeam,
      scored: game.homeScore,
      allowed: game.awayScore
    })
  }

  if (!leaguePPG || leaguePPG <= 0) {
    const empty = {
      season: teamScores2026.season,
      beforeWeek,
      gamesIncluded: games.length,
      leaguePPG,
      teams: {}
    }

    ratingsCache.set(cacheKey, empty)
    return empty
  }

  // League-average priors keep early-season and outlier results stable.
  // Start with smoothed raw factors, then correct for opponent strength.
  let offenseFactors = {}
  let defenseFactors = {}

  for (const id of teamIds) {
    const records = logs[id]
    const gamesPlayed = records.length

    const scored = records.reduce(
      (sum, x) => sum + x.scored,
      0
    )

    const allowed = records.reduce(
      (sum, x) => sum + x.allowed,
      0
    )

    const denominator =
      (gamesPlayed + PRIOR_GAMES) * leaguePPG

    offenseFactors[id] = clamp(
      (scored + PRIOR_GAMES * leaguePPG) / denominator,
      MIN_FACTOR,
      MAX_FACTOR
    )

    defenseFactors[id] = clamp(
      (allowed + PRIOR_GAMES * leaguePPG) / denominator,
      MIN_FACTOR,
      MAX_FACTOR
    )
  }

  // Estimate each team's output after correcting its opponents' ratings.
  // Update simultaneously and damp each iteration for stability.
  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    const nextOffense = {}
    const nextDefense = {}

    for (const id of teamIds) {
      const records = logs[id]

      const denominator =
        (records.length + PRIOR_GAMES) * leaguePPG

      const correctedScored = records.reduce(
        (sum, game) =>
          sum + game.scored / defenseFactors[game.opponent],
        PRIOR_GAMES * leaguePPG
      )

      const correctedAllowed = records.reduce(
        (sum, game) =>
          sum + game.allowed / offenseFactors[game.opponent],
        PRIOR_GAMES * leaguePPG
      )

      const offenseTarget = clamp(
        correctedScored / denominator,
        MIN_FACTOR,
        MAX_FACTOR
      )

      const defenseTarget = clamp(
        correctedAllowed / denominator,
        MIN_FACTOR,
        MAX_FACTOR
      )

      nextOffense[id] =
        offenseFactors[id] * (1 - DAMPING) +
        offenseTarget * DAMPING

      nextDefense[id] =
        defenseFactors[id] * (1 - DAMPING) +
        defenseTarget * DAMPING
    }

    offenseFactors = nextOffense
    defenseFactors = nextDefense
  }

  const teams = {}

  for (const id of teamIds) {
    const records = logs[id]
    const gamesPlayed = records.length

    const pointsScored = records.reduce(
      (sum, x) => sum + x.scored,
      0
    )

    const pointsAllowed = records.reduce(
      (sum, x) => sum + x.allowed,
      0
    )

    const avg = values =>
      values.length
        ? values.reduce((sum, value) => sum + value, 0) /
          values.length
        : null

    teams[id] = {
      gamesPlayed,

      rawOffensePPG: gamesPlayed
        ? pointsScored / gamesPlayed
        : null,

      rawAllowedPPG: gamesPlayed
        ? pointsAllowed / gamesPlayed
        : null,

      adjustedOffensePPG:
        leaguePPG * offenseFactors[id],

      adjustedAllowedPPG:
        leaguePPG * defenseFactors[id],

      offenseFactor: offenseFactors[id],
      defenseFactor: defenseFactors[id],

      // >1 means the offense faced more permissive defenses.
      defensesFacedFactor: avg(
        records.map(
          game => defenseFactors[game.opponent]
        )
      ),

      // >1 means the defense faced stronger offenses.
      offensesFacedFactor: avg(
        records.map(
          game => offenseFactors[game.opponent]
        )
      )
    }
  }

  const result = {
    season: teamScores2026.season,
    beforeWeek,
    gamesIncluded: games.length,
    leaguePPG,
    teams
  }

  ratingsCache.set(cacheKey, result)
  return result
}

/**
 * Expected points for one offense against one defense, before any
 * yardage, home/away, or manual game-condition modifiers.
 *
 * Example:
 * getOpponentAdjustedExpectedPoints('CAR', 'DEN')
 *
 * Historical test:
 * getOpponentAdjustedExpectedPoints(
 *   'CAR',
 *   'DEN',
 *   { beforeWeek: 9 }
 * )
 */
export function getOpponentAdjustedExpectedPoints(
  offenseId,
  defenseId,
  options = {}
) {
  if (
    !offenseId ||
    !defenseId ||
    offenseId === defenseId
  ) {
    return null
  }

  const ratings = getOpponentAdjustedRatings(options)
  const offense = ratings.teams[offenseId]
  const defense = ratings.teams[defenseId]

  if (
    !offense ||
    !defense ||
    offense.gamesPlayed < MIN_GAMES ||
    defense.gamesPlayed < MIN_GAMES ||
    !Number.isFinite(ratings.leaguePPG)
  ) {
    return null
  }

  return {
    expectedPoints:
      ratings.leaguePPG *
      offense.offenseFactor *
      defense.defenseFactor,

    offenseAdjustedPPG:
      offense.adjustedOffensePPG,

    defenseAdjustedAllowedPPG:
      defense.adjustedAllowedPPG,

    offenseFactor: offense.offenseFactor,
    defenseFactor: defense.defenseFactor,

    leaguePPG: ratings.leaguePPG,

    offenseGames: offense.gamesPlayed,
    defenseGames: defense.gamesPlayed
  }
}
