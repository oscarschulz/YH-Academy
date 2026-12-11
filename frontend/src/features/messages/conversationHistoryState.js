// Keep cached history in place; an empty thread is confirmed only after loading succeeds.
export function conversationHistoryState(messageCount, pending, failed) {
  if (messageCount > 0) return 'messages'
  if (failed) return 'error'
  return pending ? 'pending' : 'empty'
}
