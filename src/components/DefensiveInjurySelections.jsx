
 // NFL Analytics v1.3 — manual defensive injuries and returns.
 // UI only: this file does not modify projections or verify injury status.

const POSITION_GROUPS = [
  { id: 'EDGE', title: 'Edge Rushers', slots: ['EDGE1', 'EDGE2'] },
  { id: 'DT', title: 'Interior Defensive Line', slots: ['DT1', 'DT2'] },
  { id: 'LB', title: 'Linebackers', slots: ['LB1', 'LB2'] },
  { id: 'CB', title: 'Cornerbacks', slots: ['CB1', 'CB2', 'CB3'] },
  { id: 'S', title: 'Safeties', slots: ['S1', 'S2'] }
]

const VALID_SLOTS = new Set(
  POSITION_GROUPS.flatMap(group => group.slots)
)

function activeSelections(selections) {
  return (Array.isArray(selections) ? selections : []).filter(
    item =>
      VALID_SLOTS.has(item?.position) &&
      ['out', 'returning'].includes(item.status)
  )
}

function TeamDefense({ teamId, side, selections, onChange }) {
  const active = activeSelections(selections)

  const findSlot = position =>
    active.find(item => item.position === position)

  const toggleSlot = position => {
    const existing = findSlot(position)

    onChange?.(
      existing
        ? active.filter(item => item.position !== position)
        : [
            ...active,
            {
              position,
              status: 'out',
              missedGames: '',
              playerName: '',
              importance: 'starter'
            }
          ]
    )
  }

  const updateSlot = (position, patch) => {
    onChange?.(
      active.map(item =>
        item.position === position
          ? { ...item, ...patch }
          : item
      )
    )
  }

  return (
    <div
      style={{
        minWidth: 0,
        padding: '12px',
        background: '#141b24',
        border: '1px solid #384657',
        borderRadius: '9px'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px'
        }}
      >
        <strong style={{ color: '#e4eaf2', fontSize: '12px' }}>
          {side === 'away' ? 'Away' : 'Home'} — {teamId}
        </strong>
        <span style={{ color: '#96a3b4', fontSize: '10px' }}>
          {active.length} flagged
        </span>
      </div>

      {POSITION_GROUPS.map(group => {
        const flaggedInGroup = group.slots.filter(findSlot).length

        return (
          <details
            key={group.id}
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
              {group.title}
              {flaggedInGroup > 0 ? ` (${flaggedInGroup} flagged)` : ''}
            </summary>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '7px',
                marginTop: '12px'
              }}
            >
              {group.slots.map(position => {
                const pressed = Boolean(findSlot(position))

                return (
                  <button
                    key={position}
                    type="button"
                    aria-pressed={pressed}
                    aria-label={`${teamId} flag ${position}`}
                    onClick={() => toggleSlot(position)}
                    style={{
                      flex: '1 1 60px',
                      padding: '9px 6px',
                      background: pressed ? '#294964' : '#253140',
                      color: pressed ? '#b6e0ff' : '#aebac9',
                      border: pressed
                        ? '1px solid #89c9ff'
                        : '1px solid #384657',
                      borderRadius: '7px',
                      fontFamily: 'inherit',
                      fontSize: '11px',
                      fontWeight: '800',
                      cursor: 'pointer'
                    }}
                  >
                    {position}
                  </button>
                )
              })}
            </div>

            {group.slots.filter(findSlot).map(position => {
              const item = findSlot(position)
              const normalizedName = (item.playerName ?? '')
                .trim()
                .toLocaleLowerCase()

              const duplicateName = Boolean(normalizedName) &&
                active.some(other =>
                  other.position !== position &&
                  (other.playerName ?? '').trim().toLocaleLowerCase() === normalizedName
                )

              return (
                <div
                  key={position}
                  style={{
                    marginTop: '9px',
                    padding: '10px',
                    background: '#141b24',
                    border: '1px solid #43576b',
                    borderRadius: '7px'
                  }}
                >
                  <strong style={{ color: '#89c9ff', fontSize: '11px' }}>
                    {position}
                  </strong>

                  <label
                    style={{
                      display: 'block',
                      color: '#aebac9',
                      fontSize: '10px',
                      marginTop: '9px'
                    }}
                  >
                    Player name (optional)
                    <input
                      type="text"
                      value={item.playerName ?? ''}
                      placeholder="Manual name"
                      onChange={event => updateSlot(position, {
                        playerName: event.target.value
                      })}
                      style={{
                        display: 'block',
                        boxSizing: 'border-box',
                        width: '100%',
                        padding: '8px',
                        marginTop: '4px',
                        background: '#253140',
                        border: '1px solid #53667a',
                        borderRadius: '6px',
                        color: '#e4eaf2',
                        fontFamily: 'inherit',
                        fontSize: '11px'
                      }}
                    />
                  </label>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))',
                      gap: '8px',
                      marginTop: '9px'
                    }}
                  >
                    <label style={{ color: '#aebac9', fontSize: '10px' }}>
                      Availability
                      <select
                        aria-label={`${teamId} ${position} availability`}
                        value={item.status}
                        onChange={event => updateSlot(position, {
                          status: event.target.value
                        })}
                        style={selectStyle}
                      >
                        <option value="out">OUT</option>
                        <option value="returning">Returning</option>
                      </select>
                    </label>

                    <label style={{ color: '#aebac9', fontSize: '10px' }}>
                      Player importance
                      <select
                        aria-label={`${teamId} ${position} importance`}
                        value={item.importance ?? 'starter'}
                        onChange={event => updateSlot(position, {
                          importance: event.target.value
                        })}
                        style={selectStyle}
                      >
                        <option value="key">Key starter</option>
                        <option value="starter">Starter</option>
                        <option value="rotation">Rotation</option>
                      </select>
                    </label>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '7px',
                      marginTop: '10px',
                      color: '#aebac9',
                      fontSize: '11px'
                    }}
                  >
                    <span>Previous team games missed</span>
                    <input
                      type="number"
                      min="0"
                      max="18"
                      step="1"
                      placeholder="Unknown"
                      value={item.missedGames ?? ''}
                      onChange={event => {
                        const raw = event.target.value
                        updateSlot(position, {
                          missedGames: raw === ''
                            ? ''
                            : Math.min(18, Math.max(0, Math.trunc(Number(raw) || 0)))
                        })
                      }}
                      style={{
                        width: '88px',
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

                  {duplicateName && (
                    <p style={{ color: '#e6cb90', fontSize: '10px', lineHeight: '1.6' }}>
                      This name is already flagged in another slot.
                      Each player should be counted only once.
                    </p>
                  )}
                </div>
              )
            })}
          </details>
        )
      })}
    </div>
  )
}

const selectStyle = {
  display: 'block',
  boxSizing: 'border-box',
  width: '100%',
  padding: '8px',
  marginTop: '4px',
  background: '#253140',
  border: '1px solid #53667a',
  borderRadius: '6px',
  color: '#e4eaf2',
  fontFamily: 'inherit',
  fontSize: '11px'
}

export default function DefensiveInjurySelections({
  awayTeam,
  homeTeam,
  awaySelections = [],
  homeSelections = [],
  onAwayChange,
  onHomeChange
}) {
  const totalFlags =
    activeSelections(awaySelections).length +
    activeSelections(homeSelections).length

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
        Defensive Injuries & Returns
        {totalFlags > 0 ? ` — ${totalFlags} flagged` : ''}
      </summary>

      <p
        style={{
          color: '#96a3b4',
          fontSize: '11px',
          lineHeight: '1.7',
          margin: '12px 0'
        }}
      >
        Select defensive positions and manually mark players OUT or
        Returning. Add names if useful, choose their approximate role,
        and enter previous team games missed (0 for a new absence).
        These are flexible roster slots, not verified depth charts.
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: '10px'
        }}
      >
        <TeamDefense
          teamId={awayTeam}
          side="away"
          selections={awaySelections}
          onChange={onAwayChange}
        />
        <TeamDefense
          teamId={homeTeam}
          side="home"
          selections={homeSelections}
          onChange={onHomeChange}
        />
      </div>

      <p
        style={{
          margin: '12px 0 0',
          color: '#77889d',
          fontSize: '10px',
          lineHeight: '1.7'
        }}
      >
        Defensive player availability and individual performance are not
        verified by the current dataset. Names and importance are manually
        entered. This panel does not change projections yet.
      </p>
    </details>
  )
}
