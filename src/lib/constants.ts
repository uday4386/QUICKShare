export const MAX_TOTAL_BYTES = 1024 * 1024 * 1024
export const MAX_FILES = 50
/** Keep each stored object below Supabase Free's 50 MB per-file ceiling. */
export const MAX_STORAGE_OBJECT_BYTES = 50_000_000
export const UPLOAD_PART_BYTES = 45_000_000
/** Large enough for SAP payloads / IDocs / XML dumps */
export const MAX_TEXT_CHARS = 2_000_000

