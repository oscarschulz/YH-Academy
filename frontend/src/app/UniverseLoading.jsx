import './UniverseLoading.css'

export default function UniverseLoading({ title = 'Loading Universe', description, variant, embedded = false, error = false, action }) {
  const inline = variant === 'panel' || embedded
  return (
    <div className={inline ? 'yhu-universe-loading yhu-universe-loading--panel' : 'yhu-universe-loading'} role={error ? "alert" : "status"}>
      {!embedded && !error && <img src="/pwa/yhu-gold-64.png" alt="" width={64} height={64} />}
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {!error && <div className="yhu-universe-loading-track" aria-hidden="true"><span /></div>}
      {action}
    </div>
  )
}
