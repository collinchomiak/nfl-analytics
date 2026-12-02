
 // NFL Analytics v1.3 — manual game-weather selections.
 // These controls do not retrieve forecasts or affect predictions yet.

export const DEFAULT_GAME_WEATHER = Object.freeze({
  heavyRain: false,
  strongWind: false,
  snow: false,
  roofClosed: false
})

const WEATHER_OPTIONS = [
  {
    key: 'heavyRain',
    label: 'Heavy rain',
    description: 'Persistent or intense rain that may affect grip, footing, and passing.'
  },
  {
    key: 'strongWind',
    label: 'Strong wind',
    description: 'Sustained winds or gusts that may affect throws, punts, and kicking.'
  },
  {
    key: 'snow',
    label: 'Snow',
    description: 'Falling or accumulating snow that may affect footing and ball handling.'
  }
]

const controlStyle = {
  width: '17px',
  height: '17px',
  accentColor: '#89c9ff',
  cursor: 'pointer',
  flexShrink: 0
}

const getWeather = conditions => ({
  heavyRain: conditions?.heavyRain === true,
  strongWind: conditions?.strongWind === true,
  snow: conditions?.snow === true,
  roofClosed: conditions?.roofClosed === true
})

export default function WeatherSelections({
  conditions = DEFAULT_GAME_WEATHER,
  onChange
}) {
  const weather = getWeather(conditions)
  const flagged = WEATHER_OPTIONS.filter(option => weather[option.key])

  const updateFlag = (key, checked) => {
    onChange?.({
      ...weather,
      [key]: checked
    })
  }

  const setRoofClosed = checked => {
    onChange?.({
      ...weather,
      // A closed roof removes the outdoor-weather assumptions.
      heavyRain: checked ? false : weather.heavyRain,
      strongWind: checked ? false : weather.strongWind,
      snow: checked ? false : weather.snow,
      roofClosed: checked
    })
  }

  const reset = () => {
    onChange?.({ ...DEFAULT_GAME_WEATHER })
  }

  const description = weather.roofClosed
    ? 'Indoor / roof closed — no outdoor weather selected'
    : flagged.length
      ? flagged.map(option => option.label).join(' · ')
      : 'No severe weather selected'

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
        Game Weather
        {flagged.length > 0 && !weather.roofClosed
          ? ` — ${flagged.length} condition${flagged.length === 1 ? '' : 's'} flagged`
          : ''}
      </summary>

      <p
        style={{
          margin: '12px 0',
          color: '#96a3b4',
          fontSize: '11px',
          lineHeight: '1.7'
        }}
      >
        Select conditions expected during the game. Weather applies to
        both teams, but future scoring adjustments will account for each
        offense's passing and rushing tendencies separately. These are
        manual assumptions, not a live forecast.
      </p>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '11px',
          background: '#253140',
          border: '1px solid #43576b',
          borderRadius: '8px',
          cursor: 'pointer'
        }}
      >
        <input
          type="checkbox"
          checked={weather.roofClosed}
          onChange={event => setRoofClosed(event.target.checked)}
          style={controlStyle}
        />
        <span>
          <strong style={{ color: '#e4eaf2', fontSize: '11px' }}>
            Indoor stadium / roof closed
          </strong>
          <span
            style={{
              display: 'block',
              marginTop: '3px',
              color: '#96a3b4',
              fontSize: '10px',
              lineHeight: '1.5'
            }}
          >
            Ignores outdoor conditions. Select this manually; the
            dashboard does not verify stadium roof status.
          </span>
        </span>
      </label>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '9px',
          marginTop: '10px'
        }}
      >
        {WEATHER_OPTIONS.map(option => (
          <label
            key={option.key}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '9px',
              padding: '11px',
              background: '#1c2733',
              border: weather[option.key]
                ? '1px solid #89c9ff'
                : '1px solid #384657',
              borderRadius: '8px',
              opacity: weather.roofClosed ? 0.5 : 1,
              cursor: weather.roofClosed ? 'not-allowed' : 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={weather[option.key]}
              disabled={weather.roofClosed}
              onChange={event =>
                updateFlag(option.key, event.target.checked)
              }
              style={controlStyle}
            />
            <span>
              <strong style={{ color: '#e4eaf2', fontSize: '11px' }}>
                {option.label}
              </strong>
              <span
                style={{
                  display: 'block',
                  color: '#96a3b4',
                  fontSize: '10px',
                  marginTop: '5px',
                  lineHeight: '1.6'
                }}
              >
                {option.description}
              </span>
            </span>
          </label>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          marginTop: '12px'
        }}
      >
        <span style={{ color: '#aebac9', fontSize: '11px' }}>
          {description}
        </span>
        <button
          type="button"
          onClick={reset}
          disabled={!weather.roofClosed && flagged.length === 0}
          style={{
            padding: '7px 10px',
            background: '#253140',
            border: '1px solid #53667a',
            borderRadius: '6px',
            color: '#e4eaf2',
            fontSize: '11px',
            fontFamily: 'inherit',
            cursor: 'pointer',
            opacity: !weather.roofClosed && flagged.length === 0 ? 0.5 : 1
          }}
        >
          Clear conditions
        </button>
      </div>

      <p
        style={{
          color: '#77889d',
          fontSize: '10px',
          lineHeight: '1.7',
          margin: '12px 0 0'
        }}
      >
        Multiple conditions can be selected together, such as rain and wind.
        Temperature, exact wind speed, and precipitation intensity are not
        measured by these controls. No prediction changes occur yet.
      </p>
    </details>
  )
}
