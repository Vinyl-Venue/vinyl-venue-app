// Columns of `profiles` that other people may read. `email` is deliberately absent:
// the database only lets you read your own address (use the signed-in user's email).
export const PROFILE_COLS =
  'id, created_at, display_name, avatar_url, bio, band_name, now_spinning_album_id, now_spinning_updated_at, gear_notes, digest_frequency, digest_last_seen_at, digest_email_enabled, digest_last_emailed_at, show_in_ticker, shelf_public'
