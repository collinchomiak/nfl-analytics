
import playerData from './playerStats2026.json'

// NFL Analytics v1.3 — quarterback context only.
// No scoring adjustments are applied here.
// Primary passer = QB with the most passing attempts in a game;
// this is NOT an official record of who started.

const RECENCY_DECAY = 0.9

const number = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const regularSeasonRows = (playerData.players ?? []).filter(row =>
  row.season_type === 'REG' && row.game_id && row.team
)

const quarterbacks = new Map()
const teamGames = new Map()
const quarterbackGames = new Map()

const teamGameKey = (teamId, gameId) => `${teamId}|${gameId}`

const quarterbackGameKey = (id, teamId, gameId) =>
  `${id}|${teamId}|${gameId}`

for (const row of regularSeasonRows) {
  const key = teamGameKey(row.team, row.game_id)

  if (!teamGames.has(key)) {
    teamGames.set(key, {
      team: row.team,
      gameId: row.game_id,
      week: number(row.week)
    })
  }

  if (row.position !== 'QB' || !row.player_id) continue

  const id = row.player_id

  if (!quarterbacks.has(id)) {
    quarterbacks.set(id, {
      id,
      name: row.player_display_name || id,
      teams: new Set()
    })
  }

  const quarterback = quarterbacks.get(id)
  quarterback.teams.add(row.team)

  if (row.player_display_name) {
    quarterback.name = row.player_display_name
  }

  const gameKey = quarterbackGameKey(
    id,
    row.team,
    row.game_id
  )

  if (!quarterbackGames.has(gameKey)) {
    quarterbackGames.set(gameKey, {
      playerId: id,
      team: row.team,
      gameId: row.game_id,
      week: number(row.week),
      attempts: 0,
      completions: 0,
      passingYards: 0,
      passingTDs: 0,
      interceptions: 0
    })
  }

  const game = quarterbackGames.get(gameKey)

  game.attempts += number(row.attempts)
  game.completions += number(row.completions)
  game.passingYards += number(row.passing_yards)
  game.passingTDs += number(row.passing_tds)
  game.interceptions += number(row.passing_interceptions)
}

const allQuarterbackGames = [...quarterbackGames.values()]

function gamesForTeam(teamId) {
  return [...teamGames.values()]
    .filter(game => game.team === teamId)
    .sort((a, b) =>
      b.week - a.week ||
      b.gameId.localeCompare(a.gameId)
    )
}

function passersForGame(teamId, gameId) {
  return allQuarterbackGames
    .filter(game =>
      game.team === teamId &&
      game.gameId === gameId
    )
    .sort((a, b) =>
      b.attempts - a.attempts ||
      b.passingYards - a.passingYards ||
      a.playerId.localeCompare(b.playerId)
    )
}

function primaryPasser(teamId, gameId) {
  const first = passersForGame(teamId, gameId)[0]

  return first?.attempts > 0 ? first : null
}

function summarize(gameRows) {
  const sum = field => gameRows.reduce(
    (total, game) => total + game[field],
    0
  )

  return {
    games: gameRows.length,
    attempts: sum('attempts'),
    completions: sum('completions'),
    passingYards: sum('passingYards'),
    passingTDs: sum('passingTDs'),
    interceptions: sum('interceptions')
  }
}

// The most recent identifiable primary passer is our UI
// suggestion, not a confirmed upcoming starter.

export function getSuggestedQuarterback(teamId) {
  for (const game of gamesForTeam(teamId)) {
    const passer = primaryPasser(teamId, game.gameId)

    if (passer) return passer.playerId
  }

  return null
}

// All available team games contribute.
// Newer games carry more weight; older games are never
// removed by an arbitrary week or game-count cutoff.

export function getQuarterbackContext(
  teamId,
  quarterbackId
) {
  const quarterback = quarterbacks.get(quarterbackId)

  if (!teamId || !quarterback) return null

  const games = gamesForTeam(teamId)

  const seasonRows = allQuarterbackGames.filter(
    game => game.playerId === quarterbackId
  )

  const teamRows = seasonRows.filter(
    game => game.team === teamId
  )

  let totalPrimaryWeight = 0
  let selectedPrimaryWeight = 0
  let totalAttemptWeight = 0
  let selectedAttemptWeight = 0

  const gameDetails = games.map((game, index) => {
    const passers = passersForGame(
      teamId,
      game.gameId
    )

    const primary = passers[0]?.attempts > 0
      ? passers[0]
      : null

    const selected = passers.find(
      passer => passer.playerId === quarterbackId
    )

    // The latest team game receives weight 1.
    // Every older game receives 90% of the weight
    // of the next newer game.
    const weight = RECENCY_DECAY ** index

    const totalAttempts = passers.reduce(
      (sum, passer) => sum + passer.attempts,
      0
    )

    if (primary) {
      totalPrimaryWeight += weight

      if (primary.playerId === quarterbackId) {
        selectedPrimaryWeight += weight
      }
    }

    totalAttemptWeight += totalAttempts * weight

    selectedAttemptWeight +=
      (selected?.attempts ?? 0) * weight

    return {
      week: game.week,
      gameId: game.gameId,

      primaryPasserId:
        primary?.playerId ?? null,

      primaryPasserName: primary
        ? quarterbacks.get(primary.playerId)?.name ??
          primary.playerId
        : null,

      selectedAppeared: Boolean(selected),

      selectedLedInAttempts:
        primary?.playerId === quarterbackId,

      selectedAttempts:
        selected?.attempts ?? 0,

      teamQBAttempts: totalAttempts
    }
  })

  const teamAppearances = gameDetails.filter(
    game => game.selectedAppeared
  ).length

  const teamGamesAsPrimaryPasser = gameDetails.filter(
    game => game.selectedLedInAttempts
  ).length

  // Count consecutive team games, starting with the
  // most recent, in which this QB led passing attempts.

  let currentPrimaryPasserStreak = 0

  for (const game of gameDetails) {
    if (!game.selectedLedInAttempts) break

    currentPrimaryPasserStreak++
  }

  const lastAppearanceIndex = gameDetails.findIndex(
    game => game.selectedAppeared
  )

  const lastPrimaryIndex = gameDetails.findIndex(
    game => game.selectedLedInAttempts
  )

  return {
    teamId,
    quarterbackId,
    quarterbackName: quarterback.name,

    teamsPlayedFor:
      [...quarterback.teams].sort(),

    teamGamesAvailable: games.length,

    teamAppearances,
    teamGamesAsPrimaryPasser,
    currentPrimaryPasserStreak,

    // null means no appearance with this team
    // is recorded in the available data.

    teamGamesSinceLastAppearance:
      lastAppearanceIndex === -1
        ? null
        : lastAppearanceIndex,

    teamGamesSinceLastPrimary:
      lastPrimaryIndex === -1
        ? null
        : lastPrimaryIndex,

    lastTeamAppearanceWeek:
      lastAppearanceIndex === -1
        ? null
        : gameDetails[lastAppearanceIndex].week,

    // Weighted share of team games with an
    // identifiable primary passer (0 to 1).

    recencyWeightedPrimaryShare:
      totalPrimaryWeight > 0
        ? selectedPrimaryWeight / totalPrimaryWeight
        : null,

    // Weighted share of the team's quarterback
    // passing attempts (0 to 1).

    recencyWeightedPassingAttemptShare:
      totalAttemptWeight > 0
        ? selectedAttemptWeight / totalAttemptWeight
        : null,

    // All games are retained in these summaries.

    fullSeason: summarize(seasonRows),

    withSelectedTeam: summarize(teamRows),

    gameDetails
  }
}

// Display QBs who have appeared for the selected team first.
// League-wide options allow manual selection of a newly
// traded quarterback who hasn't played for this team yet.

export function getQuarterbackOptions(teamId) {
  const options = [...quarterbacks.values()].map(
    quarterback => {
      const context = getQuarterbackContext(
        teamId,
        quarterback.id
      )

      return {
        id: quarterback.id,
        name: quarterback.name,

        teamsPlayedFor:
          [...quarterback.teams].sort(),

        hasTeamHistory:
          context.teamAppearances > 0,

        seasonGames:
          context.fullSeason.games,

        teamGames:
          context.withSelectedTeam.games,

        teamAttempts:
          context.withSelectedTeam.attempts,

        teamGamesAsPrimaryPasser:
          context.teamGamesAsPrimaryPasser,

        currentPrimaryPasserStreak:
          context.currentPrimaryPasserStreak,

        recencyWeightedPrimaryShare:
          context.recencyWeightedPrimaryShare,

        teamGamesSinceLastAppearance:
          context.teamGamesSinceLastAppearance
      }
    }
  )

  const teamQuarterbacks = options
    .filter(quarterback => quarterback.hasTeamHistory)
    .sort((a, b) =>
      (a.teamGamesSinceLastAppearance ?? Infinity) -
        (b.teamGamesSinceLastAppearance ?? Infinity) ||

      (b.recencyWeightedPrimaryShare ?? 0) -
        (a.recencyWeightedPrimaryShare ?? 0) ||

      b.teamAttempts - a.teamAttempts ||

      a.name.localeCompare(b.name)
    )

  const otherQuarterbacks = options
    .filter(quarterback => !quarterback.hasTeamHistory)
    .sort((a, b) =>
      a.name.localeCompare(b.name)
    )

  return {
    teamQuarterbacks,
    otherQuarterbacks
  }
}
