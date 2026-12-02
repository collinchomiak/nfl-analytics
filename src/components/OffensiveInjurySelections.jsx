
import { useMemo } from 'react'
import {
  getSkillPositionOptions,
  getSkillPlayerContext
} from '../data/playerAvailability'

// NFL Analytics v1.3 — manual injury/return research UI.
// This component does not adjust projected points yet.
// Team history is NOT a confirmed current roster or injury report.

const GROUPS = [
  { position: 'WR', name: 'Wide Receivers', slots: 3 },
  { position: 'RB', name: 'Running Backs', slots: 3 },
  { position: 'TE', name: 'Tight Ends', slots: 2 }
]

const isFlagged = item =>
  (item.status === 'out' || item.status === 'returning') &&
  Boolean(item.playerId)

const flaggedCount = selections =>
  selections.filter(isFlagged).length

function RoleRow({
  teamId,
  role,
  options,
  suggestedId,
  selections,
  onChange
}) {
  const existing = selections.find(item => item.role === role)
  const storedId = existing?.playerId

  const playerId = options.some(item => item.id === storedId)
    ? storedId
    : (suggestedId ?? '')

  const status = existing?.status ?? 'normal'
  const missedGames = existing?.missedGames ?? ''

  const player = playerId
    ? getSkillPlayerContext(teamId, playerId)
    : null

  const duplicated = status !== 'normal' &&
    selections.some(item =>
      item.role !== role &&
      item.playerId === playerId &&
      isFlagged(item)
    )

  const change = patch => {
    const updated = {
      role,
      playerId,
      status,
      missedGames,
      ...patch
    }

    onChange?.([
      ...selections.filter(item => item.role !== role),
      updated
    ])
  }

  return (
    <div
      style={{
        padding: '11px',
        marginTop: '8px',
        background: '#1c2733',
        border: status === 'normal'
          ? '1px solid #384657'
          : '1px solid #5d7590',
        borderRadius: '8px'
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px'
        }}
      >
        <strong
          style={{
            color: '#89c9ff',
            fontSize: '12px',
            minWidth: '36px'
          }}
        >
          {role}
        </strong>

        <select
          aria-label={`${teamId} ${role} player`}
          value={playerId}
          disabled={options.length === 0}
          onChange={event =>
            change({ playerId: event.target.value })
          }
          style={{
            flex: '1 1 135px',
            minWidth: 0,
            padding: '8px',
            background: '#253140',
            border: '1px solid #53667a',
            borderRadius: '6px',
            color: '#e4eaf2',
            fontFamily: 'inherit',
            fontSize: '11px'
          }}
        >
          <option value="" disabled>
            {options.length === 0
              ? 'No player history'
              : 'Choose player'}
          </option>

          {options.map(option => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>

        <select
          aria-label={`${teamId} ${role} availability`}
          value={status}
          disabled={!playerId}
          onChange={event =>
            change({ status: event.target.value })
          }
          style={{
            flex: '0 1 115px',
            minWidth: '108px',
            padding: '8px',
            background: '#253140',
            border: '1px solid #53667a',
            borderRadius: '6px',
            color: '#e4eaf2',
            fontFamily: 'inherit',
            fontSize: '11px'
          }}
        >
          <option value="normal">No adjustment</option>
          <option value="out">OUT</option>
          <option value="returning">Returning</option>
        </select>
      </div>

      {player && (
        <div
          style={{
            marginTop: '6px',
            color: '#8392a5',
            fontSize: '10px',
            lineHeight: '1.6'
          }}
        >
          {player.withSelectedTeam.gamesWithRecordedStats}
          {' '}recorded game(s) with {teamId} · Last stat line:{' '}
          {player.lastRecordedWeek === null
            ? 'none'
            : `Week ${player.lastRecordedWeek}`}
        </div>
      )}

      {status !== 'normal' && playerId && (
        <label
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '7px',
            marginTop: '10px',
            color: '#aebac9',
            fontSize: '11px'
          }}
        >
          <span>
            Consecutive team games missed before this matchup
          </span>

          <input
            type="number"
            min="0"
            max="18"
            placeholder="Unknown"
            value={missedGames}
            onChange={event => {
              const value = event.target.value

              change({
                missedGames: value === ''
                  ? ''
                  : Math.min(
                      18,
                      Math.max(0, Math.trunc(Number(value) || 0))
                    )
              })
            }}
            style={{
              width: '90px',
              padding: '7px',
              background: '#253140',
              border: '1px solid #53667a',
              borderRadius: '6px',
              color: '#e4eaf2',
              fontFamily: 'inherit',
              fontSize: '11px'
            }}
          />
        </label>
      )}

      {duplicated && (
        <p
          style={{
            color: '#e6cb90',
            fontSize: '10px',
            lineHeight: '1.6',
            margin: '8px 0 0'
          }}
        >
          This player is flagged in another role.
          Select each injured player only once to avoid
          a duplicate adjustment later.
        </p>
      )}
    </div>
  )
}

function TeamSkillInjuries({
  teamId,
  side,
  selections,
  onChange
}) {
  const optionsByPosition = useMemo(
    () => Object.fromEntries(
      GROUPS.map(group => [
        group.position,
        getSkillPositionOptions(teamId, group.position)
      ])
    ),
    [teamId]
  )

  return (
    <div
      style={{
        background: '#141b24',
        border: '1px solid #384657',
        borderRadius: '9px',
        padding: '12px',
        minWidth: 0
      }}
    >
      <strong
        style={{
          color: '#e4eaf2',
          fontSize: '12px'
        }}
      >
        {side === 'away' ? 'Away' : 'Home'} — {teamId}
      </strong>

      <div
        style={{
          color: '#96a3b4',
          fontSize: '10px',
          marginTop: '5px'
        }}
      >
        {flaggedCount(selections)} player(s) flagged
      </div>

      {GROUPS.map(group => {
        const options =
          optionsByPosition[group.position] ?? []

        const groupFlags = selections.filter(item =>
          item.role.startsWith(group.position) &&
          isFlagged(item)
        ).length

        return (
          <details
            key={group.position}
            style={{
              marginTop: '10px',
              padding: '9px',
              background: '#1c2733',
              border: '1px solid #303c4a',
              borderRadius: '7px'
            }}
          >
            <summary
              style={{
                cursor: 'pointer',
                color: '#e4eaf2',
                fontWeight: '700',
                fontSize: '11px'
              }}
            >
              {group.name}
              {groupFlags > 0
                ? ` (${groupFlags} flagged)`
                : ''}
            </summary>

            {Array.from(
              { length: group.slots },
              (_, index) => (
                <RoleRow
                  key={`${group.position}${index + 1}`}
                  teamId={teamId}
                  role={`${group.position}${index + 1}`}
                  options={options}
                  suggestedId={
                    options[index]?.id ?? null
                  }
                  selections={selections}
                  onChange={onChange}
                />
              )
            )}
          </details>
        )
      })}
    </div>
  )
}

export default function OffensiveInjurySelections({
  awayTeam,
  homeTeam,
  awaySelections = [],
  homeSelections = [],
  onAwayChange,
  onHomeChange
}) {
  const totalFlags =
    flaggedCount(awaySelections) +
    flaggedCount(homeSelections)

  return (
    <details
      style={{
        marginTop: '15px',
        padding: '13px',
        background: '#141b24',
        border: '1px solid #303c4a',
        borderRadius: '9px'
      }}
    >
      <summary
        style={{
          color: '#e4eaf2',
          fontSize: '12px',
          fontWeight: '800',
          cursor: 'pointer'
        }}
      >
        Offensive Injuries & Returns
        {totalFlags > 0
          ? ` — ${totalFlags} flagged`
          : ''}
      </summary>

      <p
        style={{
          color: '#96a3b4',
          fontSize: '11px',
          lineHeight: '1.7',
          margin: '12px 0'
        }}
      >
        Players are suggested from recorded carries and
        targets, not an official depth chart. Choose OUT
        or Returning manually. Games missed means prior
        team games, not calendar weeks; enter 0 for a
        newly injured player or leave blank if unknown.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '10px'
        }}
      >
        <TeamSkillInjuries
          teamId={awayTeam}
          side="away"
          selections={awaySelections}
          onChange={onAwayChange}
        />

        <TeamSkillInjuries
          teamId={homeTeam}
          side="home"
          selections={homeSelections}
          onChange={onHomeChange}
        />
      </div>

      <p
        style={{
          color: '#77889d',
          fontSize: '10px',
          lineHeight: '1.7',
          margin: '12px 0 0'
        }}
      >
        Historical stat lines do not verify injury status
        or current roster membership. These controls
        do not change projections yet.
      </p>
    </details>
  )
}
