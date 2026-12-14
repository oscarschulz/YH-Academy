import { YHUText } from '../../app/YHUText.jsx'

export default function UniversalInboxHeading({ menuRef, menuOpen, setMenuOpen, onNew, onSearch, onRefresh, loading, unreadTotal, copy }) {
  return (
    <header className="yhu-inbox-heading">
      <div>
        <small><YHUText value="YH Direct Messages" /></small>
        <h2><YHUText value="Universal Inbox" /></h2>
        <p>{unreadTotal > 0 ? (unreadTotal > 99 ? '99+ unread' : String(unreadTotal) + " unread") : <YHUText value="Private conversations" />}</p>
      </div>
      <div className="yhu-inbox-heading-actions">
        <div className="yhu-inbox-create" ref={menuRef}>
          <button type="button" className="yhu-inbox-icon" aria-label={copy("New conversation")}
            aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
          {menuOpen && (
            <div className="yhu-inbox-create-panel">
              <button type="button" onClick={() => onNew('dm')}><YHUText value="Start DM" /></button>
              <button type="button" onClick={() => onNew('group')}><YHUText value="Create Group" /></button>
              <button type="button" onClick={onSearch}><YHUText value="Search conversations" /></button>
            </div>
          )}
        </div>
        <button type="button" className="yhu-inbox-icon" aria-label={copy("Refresh conversations")}
          disabled={loading} aria-busy={loading} onClick={onRefresh}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4" /></svg>
        </button>
      </div>
    </header>
  )
}
