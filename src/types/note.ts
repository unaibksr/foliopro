export type ThemeMode = 'light' | 'dark';

export type EditorFontFamily = 'serif' | 'sans' | 'mono' | 'urdu';

export type BlockDirection = 'auto' | 'rtl' | 'ltr';

export type SyncStatus =
  | 'idle'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'unconfigured';

export type NoteVisibility = 'all' | 'selected' | 'private';

export interface NoteMeta {
  id: string;
  title: string;
  snippet: string;
  folderId: string | null;
  subject?: string | null;
  noteVisibility?: NoteVisibility;
  assignedStudentIds?: string[];
  pinned: boolean;
  tags: string[];
  links: string[];
  wordCount: number;
  readingTime: number;
  updatedAt: number;
  serverUpdatedAt?: string | null;
  synced: boolean;
  deleted: boolean;
  deletedAt?: number | null;
}

export interface NoteBody {
  id: string;
  content: string;
  plainText: string;
}

export interface FullNote extends NoteMeta {
  content: string;
  plainText: string;
}

export interface Folder {
  id: string;
  name: string;
  color: string;
  updatedAt: number;
  serverUpdatedAt?: string | null;
  synced: boolean;
  deleted: boolean;
  deletedAt?: number | null;
}

export interface PendingMedia {
  id: string;
  noteId: string;
  blob: Blob;
  mimeType: string;
  createdAt: number;
}

export interface NoteRevision {
  id: string;
  noteId: string;
  title: string;
  content: string;
  reason: 'auto' | 'ai-insert' | 'conflict' | 'manual';
  createdAt: number;
}

export type StudyCardType = 'flashcard' | 'mcq';

export interface StudyCard {
  id: string;
  noteId: string;
  subject?: string | null;
  type: StudyCardType;
  front: string;
  back: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
  leitnerBox: 1 | 2 | 3 | 4 | 5;
  nextReviewAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  provider?: string;
  selection?: string;
}

export interface AiChatRecord {
  noteId: string;
  messages: AiChatMessage[];
  updatedAt: number;
}

export interface ConflictNotice {
  id: string;
  originalNoteId: string;
  conflictNoteId: string;
  title: string;
  localTitle: string;
  localContent: string;
  remoteTitle: string;
  remoteContent: string;
  createdAt: number;
}

export interface AppearancePreferences {
  theme: ThemeMode;
  fontScale: number;
  fontFamily: EditorFontFamily;
  studyHighlightTheme: boolean;
  colonHighlights: boolean;
  quoteHighlights: boolean;
}
