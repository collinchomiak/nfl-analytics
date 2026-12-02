
import {
  getQuarterbackContext,
  getQuarterbackOptions,
  getSuggestedQuarterback
} from '../data/quarterbackContext'

// NFL Analytics v1.3 — quarterback selection and diagnostics.
// Display only for now. Selection does NOT change predicted points.

const percent = value =>
  Number.isFinite(value)
    ? `${(value * 100).toFixed(1)}%`
    : '—'

function Detail({ label, value }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: '12px',
        fontSize: '11px',
        lineHeight: '1.6'
      }}
    >
      <span style={{ color: '#96a3b4' }}>{label}</span>
      <strong style={{ color: '#e4eaf2', textAlign: 'right' }}>
        {value}
      </strong>
    </div>
  )
}

function QuarterbackPick({
  teamId,
  side,
  overrideId,
  onOverrideChange
}) {
  const { teamQuarterbacks, otherQuarterbacks } =
    getQuarterbackOptions(teamId)

  const suggestedId = getSuggestedQuarterback(teamId)
  const selectedId = overrideId ?? suggestedId
  const context = selectedId
    ? getQuarterbackContext(teamId, selectedId)
    : null

  const suggested = teamQuarterbacks.find(
    quarterback => quarterback.id === suggestedId
  )

  const selectValue = overrideId ?? '__auto__'
  const isManual = overrideId !== null && overrideId !== undefined

  return (
    <div
      style={{
        padding: '13px',
        background: '#1c2733',
        border: '1px solid #384657',
        borderRadius: '9px',
        minWidth: 0
      }}
    >
      <label
        htmlFor={`qb-${side}`}
        style={{
          display: 'block',
          color: '#e4eaf2',
          fontSize: '12px',
          fontWeight: '800',
          marginBottom: '8px'
        }}
      >
        {side === 'away' ? 'Away' : 'Home'} — {teamId} QB
      </label>

      <select
        id={`qb-${side}`}
        value={selectValue}
        onChange={event => {
          const nextId = event.target.value
          onOverrideChange?.(
            nextId === '__auto__' ? null : nextId
          )
        }}
        style={{
          width: '100%',
          maxWidth: '100%',
          padding: '10px',
          borderRadius: '7px',
          background: '#253140',
          border: '1px solid #53667a',
          color: '#e4eaf2',
          fontFamily: 'inherit',
          fontSize: '12px',
          cursor: 'pointer'
        }}
      >
        <option value="__auto__">
          Auto: {suggested?.name ?? 'No QB identified'}
        </option>

        {teamQuarterbacks.length > 0 && (
          <optgroup label={`QBs recorded with ${teamId}`}>
            {teamQuarterbacks.map(qb => (
              <option key={qb.id} value={qb.id}>
                {qb.name}
              </option>
            ))}
          </optgroup>
        )}

        {otherQuarterbacks.length > 0 && (
          <optgroup label="Other QBs in the data">
            {otherQuarterbacks.map(qb => (
              <option key={qb.id} value={qb.id}>
                {qb.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>

      <p
        style={{
          color: '#8392a5',
          fontSize: '10px',
          lineHeight: '1.6',
          margin: '7px 0 12px'
        }}
      >
        {isManual
          ? 'Manual selection: the QB you expect to play.'
          : 'Auto suggestion: QB who led passing attempts in the latest identifiable game.'}
      </p>

      {context ? (
        <div
          style={{
            display: 'grid',
            gap: '7px',
            paddingTop: '11px',
            borderTop: '1px solid #384657'
          }}
        >
          <Detail
            label="Recorded QB games (season)"
            value={context.fullSeason.games}
          />
          <Detail
            label={`Recorded QB games with ${teamId}`}
            value={context.withSelectedTeam.games}
          />
          <Detail
            label="Primary passer for this team"
            value={`${context.teamGamesAsPrimaryPasser} of ${context.teamGamesAvailable} games`}
          />
          <Detail
            label="Current primary-passer streak"
            value={`${context.currentPrimaryPasserStreak} games`}
          />
          <Detail
            label="Recency-weighted passing share"
            value={percent(context.recencyWeightedPassingAttemptShare)}
          />
          <Detail
            label="Last appearance with team"
            value={context.lastTeamAppearanceWeek === null
              ? 'None recorded'
              : `Week ${context.lastTeamAppearanceWeek}`}
          />

          {context.withSelectedTeam.games === 0 && (
            <p
              style={{
                color: '#e6cb90',
                fontSize: '10px',
                lineHeight: '1.6',
                margin: '5px 0 0'
              }}
            >
              This QB has no recorded appearances for {teamId}.
              His other-team history is available, but there is
              no evidence in this dataset of how this offense has
              performed with him yet.
            </p>
          )}
        </div>
      ) : (
        <p
          style={{
            color: '#8392a5',
            fontSize: '11px',
            lineHeight: '1.6',
            margin: 0
          }}
        >
          No quarterback data available for this selection.
        </p>
      )}
    </div>
  )
}

export default function QuarterbackSelections({
  awayTeam,
  homeTeam,
  awayQuarterbackOverride = null,
  homeQuarterbackOverride = null,
  onAwayQuarterbackChange,
  onHomeQuarterbackChange
}) {
  return (
    <details
      style={{
        marginTop: '15px',
        padding: '13px',
        border: '1px solid #303c4a',
        background: '#141b24',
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
        Starting QB Research
      </summary>

      <p
        style={{
          color: '#96a3b4',
          fontSize: '11px',
          lineHeight: '1.6',
          margin: '12px 0'
        }}
      >
        Select the QB expected to play for each team.
        Usage is measured across the full available season,
        with more recent games weighted more heavily.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '10px'
        }}
      >
        <QuarterbackPick
          teamId={awayTeam}
          side="away"
          overrideId={awayQuarterbackOverride}
          onOverrideChange={onAwayQuarterbackChange}
        />
        <QuarterbackPick
          teamId={homeTeam}
          side="home"
          overrideId={homeQuarterbackOverride}
          onOverrideChange={onHomeQuarterbackChange}
        />
      </div>

      <p
        style={{
          color: '#77889d',
          fontSize: '10px',
          lineHeight: '1.6',
          margin: '11px 0 0'
        }}
      >
        “Primary passer” means most passing attempts in a game,
        not an official start. QB selections are informational
        until we calibrate personnel adjustments for v1.3.
      </p>
    </details>
  )
}
