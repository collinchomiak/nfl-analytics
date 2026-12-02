
import playerData from './playerStats2026.json'

// NFL Analytics v1.3 — shared RB/WR/TE usage and availability research.
// This module does not change predictions or infer official injury status.
// A missing stat row is NOT proof that a player was inactive or injured.

const SKILL_POSITIONS = ['RB', 'WR', 'TE']
const RECENCY_DECAY = 0.90
const SMALL_SAMPLE_GAMES = 2

const num = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const regularRows = (playerData.players ?? []).filter(row =>
  row.season_type === 'REG' && row.game_id && row.team
)

const teamGameMap = new Map()
const teamGameTotals = new Map()
const playerProfiles = new Map()
const playerGameMap = new Map()

const gameKey = (teamId, gameId) => `${teamId}|${gameId}`

const playerGameKey = (playerId, teamId, gameId) =>
  `${playerId}|${teamId}|${gameId}`

for (const row of regularRows) {
  const key = gameKey(row.team, row.game_id)

  if (!teamGameMap.has(key)) {
    teamGameMap.set(key, {
      team: row.team,
      gameId: row.game_id,
      week: num(row.week)
    })

    teamGameTotals.set(key, {
      carries: 0,
      targets: 0
    })
  }

  const totals = teamGameTotals.get(key)

  totals.carries += num(row.carries)
  totals.targets += num(row.targets)

  if (
    !SKILL_POSITIONS.includes(row.position) ||
    !row.player_id
  ) {
    continue
  }

  const id = row.player_id

  if (!playerProfiles.has(id)) {
    playerProfiles.set(id, {
      id,
      name: row.player_display_name || id,
      position: row.position,
      teams: new Set()
    })
  }

  const profile = playerProfiles.get(id)

  profile.teams.add(row.team)

  if (row.player_display_name) {
    profile.name = row.player_display_name
  }

  const playerKey = playerGameKey(
    id,
    row.team,
    row.game_id
  )

  if (!playerGameMap.has(playerKey)) {
    playerGameMap.set(playerKey, {
      playerId: id,
      team: row.team,
      gameId: row.game_id,
      week: num(row.week),

      carries: 0,
      rushingYards: 0,
      rushingTDs: 0,

      targets: 0,
      receptions: 0,
      receivingYards: 0,
      receivingTDs: 0
    })
  }

  const game = playerGameMap.get(playerKey)

  game.carries += num(row.carries)
  game.rushingYards += num(row.rushing_yards)
  game.rushingTDs += num(row.rushing_tds)

  game.targets += num(row.targets)
  game.receptions += num(row.receptions)
  game.receivingYards += num(row.receiving_yards)
  game.receivingTDs += num(row.receiving_tds)
}

const allPlayerGames = [...playerGameMap.values()]
const allTeamGames = [...teamGameMap.values()]

function gamesForTeam(teamId) {
  return allTeamGames
    .filter(game => game.team === teamId)
    .sort((a, b) =>
      b.week - a.week ||
      b.gameId.localeCompare(a.gameId)
    )
}

function summarize(games) {
  const sum = field => games.reduce(
    (total, game) => total + game[field],
    0
  )

  return {
    gamesWithRecordedStats: games.length,

    carries: sum('carries'),
    rushingYards: sum('rushingYards'),
    rushingTDs: sum('rushingTDs'),

    targets: sum('targets'),
    receptions: sum('receptions'),
    receivingYards: sum('receivingYards'),
    receivingTDs: sum('receivingTDs')
  }
}

function opportunityCount(game, position) {
  return position === 'RB'
    ? game.carries + 0.7 * game.targets
    : game.targets
}

// Research profile for one RB, WR, or TE.
//
// Uses the entire available season.
// Separates production with this team from production elsewhere.
//
// Missing stat lines are not verified DNPs or injuries.

export function getSkillPlayerContext(teamId, playerId) {
  const profile = playerProfiles.get(playerId)

  if (!teamId || !profile) return null

  const teamGames = gamesForTeam(teamId)

  const seasonGames = allPlayerGames.filter(
    game => game.playerId === playerId
  )

  const withTeam = seasonGames.filter(
    game => game.team === teamId
  )

  const withTeamByGame = new Map(
    withTeam.map(game => [game.gameId, game])
  )

  let weightedPlayerTargets = 0
  let weightedTeamTargets = 0

  let weightedPlayerCarries = 0
  let weightedTeamCarries = 0

  let weightedUsage = 0
  let weightedRecordedGames = 0

  let weightedTargetsWhenRecorded = 0
  let weightedTeamTargetsWhenRecorded = 0

  let weightedCarriesWhenRecorded = 0
  let weightedTeamCarriesWhenRecorded = 0

  const gameHistory = teamGames.map((game, index) => {
    const recorded =
      withTeamByGame.get(game.gameId) ?? null

    const totals = teamGameTotals.get(
      gameKey(teamId, game.gameId)
    )

    const weight = RECENCY_DECAY ** index

    weightedTeamTargets +=
      (totals?.targets ?? 0) * weight

    weightedTeamCarries +=
      (totals?.carries ?? 0) * weight

    if (recorded) {
      weightedRecordedGames += weight

      weightedUsage +=
        opportunityCount(
          recorded,
          profile.position
        ) * weight

      weightedPlayerTargets +=
        recorded.targets * weight

      weightedPlayerCarries +=
        recorded.carries * weight

      weightedTargetsWhenRecorded +=
        recorded.targets * weight

      weightedTeamTargetsWhenRecorded +=
        (totals?.targets ?? 0) * weight

      weightedCarriesWhenRecorded +=
        recorded.carries * weight

      weightedTeamCarriesWhenRecorded +=
        (totals?.carries ?? 0) * weight
    }

    return {
      week: game.week,
      gameId: game.gameId,

      hasRecordedStatLine: Boolean(recorded),

      targets: recorded?.targets ?? null,
      carries: recorded?.carries ?? null
    }
  })

  const firstRecordedIndex = gameHistory.findLastIndex(
    game => game.hasRecordedStatLine
  )

  const lastRecordedIndex = gameHistory.findIndex(
    game => game.hasRecordedStatLine
  )

  // Counts team games starting with the player's first
  // recorded game for this team.
  //
  // An unrecorded game may represent a DNP, a game with
  // no statistical activity, or a gap in the data.

  const gamesSinceFirstRecord = firstRecordedIndex === -1
    ? 0
    : firstRecordedIndex + 1

  const gamesWithoutRecordSinceFirst = Math.max(
    0,
    gamesSinceFirstRecord - withTeam.length
  )

  const weightedRate = weightedRecordedGames > 0
    ? weightedUsage / weightedRecordedGames
    : 0

  const gamesReliability = withTeam.length /
    (withTeam.length + SMALL_SAMPLE_GAMES)

  // Usage ranking based on opportunities per recorded game.
  //
  // Recent performances are weighted more heavily,
  // but every game contributes.
  //
  // A strong WR1 isn't automatically demoted because
  // he has several recent games without recorded stats.

  const roleScore =
    weightedRate * (0.65 + 0.35 * gamesReliability)

  return {
    playerId,
    name: profile.name,
    position: profile.position,
    teamId,

    teamsPlayedFor: [...profile.teams].sort(),

    teamGamesAvailable: teamGames.length,

    fullSeason: summarize(seasonGames),
    withSelectedTeam: summarize(withTeam),

    roleScore,

    firstRecordedWeek: firstRecordedIndex < 0
      ? null
      : gameHistory[firstRecordedIndex].week,

    lastRecordedWeek: lastRecordedIndex < 0
      ? null
      : gameHistory[lastRecordedIndex].week,

    teamGamesSinceLastRecordedLine:
      lastRecordedIndex < 0
        ? null
        : lastRecordedIndex,

    teamGamesSinceFirstRecordedLine:
      gamesSinceFirstRecord,

    gamesWithoutRecordedLineSinceFirst:
      gamesWithoutRecordSinceFirst,

    // Share of ALL team usage in available games.
    // This reflects both production and games without
    // a recorded stat line.

    recencyWeightedTargetShare:
      weightedTeamTargets > 0
        ? weightedPlayerTargets / weightedTeamTargets
        : null,

    recencyWeightedCarryShare:
      weightedTeamCarries > 0
        ? weightedPlayerCarries / weightedTeamCarries
        : null,

    // Share of team usage only in games where this
    // player's own stat line is recorded.

    targetShareWhenRecorded:
      weightedTeamTargetsWhenRecorded > 0
        ? weightedTargetsWhenRecorded /
          weightedTeamTargetsWhenRecorded
        : null,

    carryShareWhenRecorded:
      weightedTeamCarriesWhenRecorded > 0
        ? weightedCarriesWhenRecorded /
          weightedTeamCarriesWhenRecorded
        : null,

    gameHistory
  }
}

// Players with recorded history for a team.
// Sorted by observed usage, NOT an official depth chart.
//
// Players who have since been traded away may still appear.
// We will allow manual selection when building the UI.

export function getSkillPositionOptions(teamId, position) {
  if (!SKILL_POSITIONS.includes(position)) {
    return []
  }

  return [...playerProfiles.values()]
    .filter(profile =>
      profile.position === position &&
      profile.teams.has(teamId)
    )
    .map(profile => {
      const context = getSkillPlayerContext(
        teamId,
        profile.id
      )

      return {
        id: profile.id,
        name: profile.name,
        position,
        teamId,

        gamesWithTeam:
          context.withSelectedTeam.gamesWithRecordedStats,

        gamesThisSeason:
          context.fullSeason.gamesWithRecordedStats,

        lastRecordedWeek:
          context.lastRecordedWeek,

        roleScore:
          context.roleScore
      }
    })
    .sort((a, b) =>
      b.roleScore - a.roleScore ||
      b.gamesWithTeam - a.gamesWithTeam ||
      a.name.localeCompare(b.name)
    )
}

// Suggested offensive roles based on usage.
//
// Examples:
// WR1, WR2, WR3
// RB1, RB2, RB3
// TE1, TE2
//
// These are NOT official depth-chart designations.

export function getSuggestedSkillRoles(teamId) {
  const counts = {
    RB: 3,
    WR: 3,
    TE: 2
  }

  return Object.fromEntries(
    SKILL_POSITIONS.map(position => [
      position,

      getSkillPositionOptions(teamId, position)
        .slice(0, counts[position])
        .map((player, index) => ({
          ...player,
          role: `${position}${index + 1}`
        }))
    ])
  )
}
