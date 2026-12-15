import './UniverseLoading.css'

export default function UniverseLoading({ title = 'Loading Universe', description, variant, embedded = false, error = false, action }) {
  const inline = variant === 'panel' || embedded
  const line = variant === 'line'
  const variantClass = line ? ' yhu-universe-loading--line' : inline ? ' yhu-universe-loading--panel' : variant === 'stage' ? ' yhu-universe-loading--stage' : ''
  return (
    <div className={'yhu-universe-loading' + variantClass} role={error ? "alert" : "status"}>
      {!line && !embedded && !error && <img src="/pwa/yhu-gold-64.png" alt="" width={64} height={64} />}
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {!error && <div className="yhu-universe-loading-track" aria-hidden="true"><span /></div>}
      {action}
    </div>
  )
}
