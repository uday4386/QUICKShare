export const MAX_TOTAL_BYTES = 1024 * 1024 * 1024
export const MAX_FILES = 50
/** Large enough for SAP payloads / IDocs / XML dumps */
export const MAX_TEXT_CHARS = 2_000_000

export const ACCEPTED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.txt', '.csv', '.rtf', '.odt', '.ods', '.odp', '.dat', '.idoc', '.sap',
  '.zip', '.rar', '.7z', '.tar', '.gz',
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.svg', '.heic', '.tif', '.tiff',
  '.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac',
  '.mp4', '.webm', '.mov', '.avi', '.mkv',
  '.msg', '.eml',
  '.json', '.xml', '.md', '.log', '.html', '.htm',
]

export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',')
