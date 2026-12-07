export interface SelectedFile {
  id: string
  file: File
}

export interface UploadTarget {
  fileId: string
  filename: string
  path: string
  token: string
  signedUrl: string
}

export interface CreateShareResponse {
  accessCode: string
  shareId: string
  deleteToken: string
  expiresAt: string
  uploads: UploadTarget[]
}

export interface SharedFileInfo {
  id: string
  filename: string
  size: number
  mimeType: string
  parts?: SharedFileInfo[]
}

export interface RetrievedShare {
  accessCode: string
  textContent: string | null
  createdAt: string
  expiresAt: string
  files: SharedFileInfo[]
}

export interface DownloadItem {
  fileId: string
  filename: string
  mimeType: string
  url: string
  expiresIn: number
}

export interface CreatedShareState {
  accessCode: string
  shareId: string
  deleteToken: string
  expiresAt: string
}
