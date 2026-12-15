export type PersonId = 'me' | 'partner';

export type ReminderTarget = 'me' | 'partner' | 'both';

export type PochaccoMood = 'idle' | 'thinking' | 'happy' | 'reminding';

export type PochaccoTone = 'playful' | 'gentle' | 'concise';

export type ThemePreset = 'coral' | 'cream' | 'sakura' | 'sky';

export type ActivePopupMode = 'none' | 'bottom' | 'bubble';

export interface MemoryCategoryDef {
  id: string;
  label: string;
  custom?: boolean;
}

export interface SoulConfig {
  agentName: string;
  tone: PochaccoTone;
  catchphrase: string;
  theme: ThemePreset;
  defaultPose: 'sit' | 'stand';
  meName: string;
  partnerName: string;
  floatingBubbleEnabled: boolean;
  bottomSheetEnabled: boolean;
  pinEnabled: boolean;
  pinCode: string;
  geminiApiKey: string;
  geminiModel: string;
  enableWebSearch: boolean;
  customMemoryCategories: MemoryCategoryDef[];
  firebaseDbUrl: string;
  coupleRoomCode: string;
  coupleSyncEnabled: boolean;
  estimatedTokensUsed: number;
}

export interface ReminderItem {
  id: string;
  title: string;
  triggerAt: number; // timestamp ms
  target: ReminderTarget;
  createdBy: PersonId;
  completed: boolean;
  notified: boolean;
  createdAt: number;
}

export interface MemoryItem {
  id: string;
  category: string;
  content: string;
  createdBy: PersonId;
  createdAt: number;
}

export interface CouplePing {
  id: string;
  from: PersonId;
  fromName: string;
  to: ReminderTarget;
  text: string;
  kind?: 'message' | 'ack';
  ackForId?: string;
  createdAt: number;
}

export interface PendingAction {
  id: string;
  type: 'create_reminder' | 'save_memory' | 'send_ping';
  status: 'pending' | 'confirmed' | 'cancelled';
  reminderDraft?: {
    title: string;
    triggerAt: number;
    target: ReminderTarget;
  };
  memoryDraft?: {
    category: string;
    content: string;
  };
  pingDraft?: {
    to: ReminderTarget;
    text: string;
  };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  sender?: PersonId;
  text: string;
  timestamp: number;
  action?: PendingAction;
  sources?: Array<{ title: string; url: string }>;
  tokensUsed?: number;
}
