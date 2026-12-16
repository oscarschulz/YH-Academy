import { YHUText } from '../../app/YHUText.jsx'
import UniverseLoading from '../../app/UniverseLoading'

export default function PlazaSignalsPanel({ signals, signalsLoading, signalsError }) {
  return (
    <details className="yhu-plaza-spa-signals">
      <summary><YHUText value="Plaza Signals" /></summary>

      <div className="yhu-plaza-spa-signals-panel">
        <div className="yh-plaza-rail-list" id="plazaRailSignals">
          {signalsLoading ? (
            <UniverseLoading title="Loading Plaza signals" variant="panel" />
          ) : (
            <>
              {signalsError && (
                <div className="yh-plaza-empty" role="status">
                  <YHUText value="Plaza Signals could not fully refresh." />
                </div>
              )}
              {signals.length ? (
                signals.map((item, index) => (
                  <article className="yh-plaza-rail-mini" key={index}>
                    <strong>{item.title}</strong>
                    <span>{item.note}</span>
                  </article>
                ))
              ) : (
                <div className="yh-plaza-empty">
                  {signalsError
                    ? <YHUText value="Plaza Signals unavailable." />
                    : <YHUText value="No recent signals yet." />}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </details>
  )
}
