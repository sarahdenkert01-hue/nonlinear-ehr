/** Default model tag for Smart Notes (matches Rust `local_ai::RECOMMENDED_MODEL`). Hidden from default UX. */
export const SMART_NOTES_RECOMMENDED_MODEL = 'phi3:mini'

export function smartNotesFailureUserMessage(): string {
  return 'Smart Notes needs setup before refining drafts.'
}

/** Map backend / network errors to therapist-friendly copy (no raw stack traces). */
export function translateSmartNotesTechnicalError(raw: string): string {
  const t = raw.toLowerCase()
  if (t.includes('timed out') || t.includes('timeout')) {
    return 'Smart Notes is taking longer than expected. Try again, or choose a smaller model in Advanced Settings.'
  }
  if (t.includes('connect') || t.includes('could not reach') || t.includes('connection')) {
    return 'The app could not reach the local AI engine.'
  }
  if (
    (t.includes('model') &&
      (t.includes('missing') ||
        t.includes('pull') ||
        t.includes('not found') ||
        t.includes('404'))) ||
    t.includes('ollama error for model')
  ) {
    return 'Smart Notes needs to finish downloading its private note model.'
  }
  if (t.includes('empty') || t.includes('invalid json')) {
    return 'The local AI engine did not respond as expected. Try Test Smart Notes again.'
  }
  if (t.includes('http')) {
    return 'The local AI engine returned an unexpected response. Check Advanced settings if you changed the engine address.'
  }
  return 'Something went wrong with Smart Notes. Try again or open Advanced settings.'
}
