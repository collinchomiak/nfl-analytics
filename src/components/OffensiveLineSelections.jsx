
 // NFL Analytics v1.3 — manual offensive-line availability controls.
 // This component records selections; it does not adjust projections.

const LINE_POSITIONS = [
  { id: 'LT', name: 'Left Tackle' },
  { id: 'LG', name: 'Left Guard' },
  { id: 'C', name: 'Center' },
  { id: 'RG', name: 'Right Guard' },
  { id: 'RT', name: 'Right Tackle' }
]

const validSelections = selections =>
  (Array.isArray(selections) ? selections : []).filter(item =>
    LINE_POSITIONS.some(position => position.id === item.position) &&
    ['out', 'returning'].includes(item.status)
  )

function TeamOffensiveLine({
  teamId,
  side,
  selections,
  onChange
}) {
  const selected = validSelections(selections)

  const getSelection = position =>
    selected.find(item => item.position === position)

  const togglePosition = position => {
    const existing = getSelection(position)

    onChange?.(
      existing
        ? selected.filter(item => item.position !== position)
        : [
            ...selected,
            {
              position,
              status: 'out',
              missedGames: ''
            }
          ]
    )
  }

  const updateSelection = (position, patch) => {
    onChange?.(
      selected.map(item =>
        item.position === position
          ? { ...item, ...patch }
          : item
      )
    )
  }

  return (
    <div
      style={{
        padding: '13px',
        background: '#141b24',
        border: '1px solid #384657',
        borderRadius: '9px',
        minWidth: 0
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap'
        }}
      >
        <strong
          style={{
            fontSize: '12px',
            color: '#e4eaf2'
          }}
        >
          {side === 'away' ? 'Away' : 'Home'} — {teamId}
        </strong>

        <span
          style={{
            fontSize: '10px',
            color: '#96a3b4'
          }}
        >
          {selected.length} flagged
        </span>
      </div>

      <div
        role="group"
        aria-label={`${teamId} offensive-line positions`}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '7px',
          marginTop: '13px'
        }}
      >
        {LINE_POSITIONS.map(({ id, name }) => {
          const active = Boolean(getSelection(id))

          return (
            <button
              type="button"
              key={id}
              title={name}
              aria-pressed={active}
              onClick={() => togglePosition(id)}
              style={{
                flex: '1 1 45px',
                padding: '10px 6px',
                background: active
                  ? '#294964'
                  : '#253140',
                color: active
                  ? '#b6e0ff'
                  : '#aebac9',
                border: active
                  ? '1px solid #89c9ff'
                  : '1px solid #384657',
                borderRadius: '7px',
                fontSize: '12px',
                fontWeight: '800',
                fontFamily: 'inherit',
                cursor: 'pointer'
              }}
            >
              {id}
            </button>
          )
        })}
      </div>

      {selected.length > 0 ? (
        <div
          style={{
            display: 'grid',
            gap: '9px',
            marginTop: '12px'
          }}
        >
          {LINE_POSITIONS
            .filter(position =>
              getSelection(position.id)
            )
            .map(position => {
              const item = getSelection(position.id)

              return (
                <div
                  key={position.id}
                  style={{
                    padding: '10px',
                    background: '#1c2733',
                    border: '1px solid #43576b',
                    borderRadius: '7px'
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
                        color: '#e4eaf2',
                        fontSize: '11px',
                        flex: '1 1 100px'
                      }}
                    >
                      {position.id} · {position.name}
                    </strong>

                    <select
                      aria-label={`${teamId} ${position.name} availability`}
                      value={item.status}
                      onChange={event =>
                        updateSelection(
                          position.id,
                          {
                            status: event.target.value
                          }
                        )
                      }
                      style={{
                        padding: '8px',
                        background: '#253140',
                        border: '1px solid #53667a',
                        borderRadius: '6px',
                        color: '#e4eaf2',
                        fontFamily: 'inherit',
                        fontSize: '11px'
                      }}
                    >
                      <option value="out">OUT</option>
                      <option value="returning">
                        Returning
                      </option>
                    </select>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px',
                      marginTop: '10px',
                      color: '#aebac9',
                      fontSize: '11px'
                    }}
                  >
                    <span>
                      Team games missed before this matchup
                    </span>

                    <input
                      type="number"
                      min="0"
                      max="18"
                      step="1"
                      placeholder="Unknown"
                      aria-label={`${teamId} ${position.name} previous team games missed`}
                      value={item.missedGames ?? ''}
                      onChange={event => {
                        const raw = event.target.value

                        const missedGames = raw === ''
                          ? ''
                          : Math.min(
                              18,
                              Math.max(
                                0,
                                Math.trunc(Number(raw) || 0)
                              )
                            )

                        updateSelection(
                          position.id,
                          { missedGames }
                        )
                      }}
                      style={{
                        width: '90px',
                        padding: '8px',
                        background: '#253140',
                        border: '1px solid #53667a',
                        borderRadius: '6px',
                        color: '#e4eaf2',
                        fontFamily: 'inherit',
                        fontSize: '11px'
                      }}
                    />
                  </label>
                </div>
              )
            })}
        </div>
      ) : (
        <p
          style={{
            color: '#8392a5',
            fontSize: '10px',
            margin: '12px 0 0',
            lineHeight: '1.6'
          }}
        >
          All five positions unflagged.
        </p>
      )}
    </div>
  )
}

export default function OffensiveLineSelections({
  awayTeam,
  homeTeam,
  awaySelections = [],
  homeSelections = [],
  onAwayChange,
  onHomeChange
}) {
  const totalFlags =
    validSelections(awaySelections).length +
    validSelections(homeSelections).length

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
          cursor: 'pointer',
          color: '#e4eaf2',
          fontSize: '12px',
          fontWeight: '800'
        }}
      >
        Offensive Line Injuries & Returns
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
        Click LT, LG, C, RG, or RT to flag a position.
        Set OUT or Returning and enter previous team games
        missed (0 if newly out; blank if unknown).
        Click the position again to clear it.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '10px'
        }}
      >
        <TeamOffensiveLine
          teamId={awayTeam}
          side="away"
          selections={awaySelections}
          onChange={onAwayChange}
        />

        <TeamOffensiveLine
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
        This records your manual lineup assumptions only.
        Our player statistics do not identify offensive-line
        starters, replacements, or verified injuries.
        No prediction adjustments are applied yet.
      </p>
    </details>
  )
}
