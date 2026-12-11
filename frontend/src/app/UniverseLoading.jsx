import './UniverseLoading.css'

export default function UniverseLoading({ title = 'Loading Universe', description, variant }) {
  return (
    <div className={variant === 'panel' ? 'yhu-universe-loading yhu-universe-loading--panel' : 'yhu-universe-loading'} role="status">
      <img src="/pwa/yhu-gold-64.png" alt="" width={64} height={64} />
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      <div className="yhu-universe-loading-track" aria-hidden="true"><span /></div>
    </div>
  )
}
