import { ChatMessage, MemoryItem, PersonId, ReminderItem, SoulConfig } from '../types';

const KEYS = {
  soul: 'pochacco_agent_soul_v1',
  messages: 'pochacco_agent_messages_v1',
  reminders: 'pochacco_agent_reminders_v1',
  memories: 'pochacco_agent_memories_v1',
  activePerson: 'pochacco_agent_person_v1',
};

export const DEFAULT_SOUL: SoulConfig = {
  agentName: '帕恰恰',
  tone: 'playful',
  catchphrase: '汪！交給我處理～',
  theme: 'coral',
  defaultPose: 'sit',
  meName: '女朋友',
  partnerName: '男朋友',
  floatingBubbleEnabled: true,
  bottomSheetEnabled: true,
  pinEnabled: false,
  pinCode: '0520',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  enableWebSearch: true,
  customMemoryCategories: [],
  firebaseDbUrl: '',
  coupleRoomCode: '',
  coupleSyncEnabled: false,
  estimatedTokensUsed: 0,
};

export const DEFAULT_MEMORIES: MemoryItem[] = [
  {
    id: 'mem-init-1',
    category: 'food',
    content: '週末想一起去吃燒肉或溫體牛火鍋',
    createdBy: 'me',
    createdAt: Date.now() - 86400_000,
  },
  {
    id: 'mem-init-2',
    category: 'note',
    content: '兩支手機都是三星 Galaxy＋三星手錶，提醒會直接震動同步',
    createdBy: 'me',
    createdAt: Date.now() - 3600_000,
  },
];

export function createInitialMessages(agentName: string): ChatMessage[] {
  return [
    {
      id: 'msg-welcome',
      role: 'assistant',
      text: `哈囉！我是你們兩人的專屬小助理「${agentName}」🐶✨\n\n隨時都可以問我問題、記下想吃的店，或是直接說：\n• 「1 分鐘後提醒我喝水」\n• 「明天早上 8 點提醒男朋友帶傘」\n• 「記住我們想去吃抹茶舒芙蕾」`,
      timestamp: Date.now(),
    },
  ];
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadSoul(): SoulConfig {
  const saved = safeParse<Partial<SoulConfig>>(localStorage.getItem(KEYS.soul), {});
  const merged = { ...DEFAULT_SOUL, ...saved };
  // Auto-migrate retired Gemini 2.x models to gemini-3.5-flash-lite
  if (
    merged.geminiModel === 'gemini-2.5-flash' ||
    merged.geminiModel === 'gemini-2.5-flash-lite' ||
    merged.geminiModel === 'gemini-2.0-flash'
  ) {
    merged.geminiModel = 'gemini-3.5-flash-lite';
  }
  if (!Array.isArray(merged.customMemoryCategories)) {
    merged.customMemoryCategories = [];
  }
  // Normalize legacy '我' meName to '女朋友' so boyfriend's phone displays "女朋友" cleanly
  if (merged.meName === '我') {
    merged.meName = '女朋友';
  }
  return merged;
}

export function saveSoul(soul: SoulConfig) {
  localStorage.setItem(KEYS.soul, JSON.stringify(soul));
}

export function loadMessages(agentName: string): ChatMessage[] {
  const saved = safeParse<ChatMessage[]>(localStorage.getItem(KEYS.messages), []);
  return saved.length > 0 ? saved : createInitialMessages(agentName);
}

export function saveMessages(messages: ChatMessage[]) {
  // Keep last 80 messages so storage stays light
  localStorage.setItem(KEYS.messages, JSON.stringify(messages.slice(-80)));
}

export function loadReminders(): ReminderItem[] {
  return safeParse<ReminderItem[]>(localStorage.getItem(KEYS.reminders), []);
}

export function saveReminders(reminders: ReminderItem[]) {
  localStorage.setItem(KEYS.reminders, JSON.stringify(reminders));
}

export function loadMemories(): MemoryItem[] {
  const raw = localStorage.getItem(KEYS.memories);
  if (raw === null) return DEFAULT_MEMORIES;
  return safeParse<MemoryItem[]>(raw, DEFAULT_MEMORIES);
}

export function saveMemories(memories: MemoryItem[]) {
  localStorage.setItem(KEYS.memories, JSON.stringify(memories));
}

export function loadActivePerson(): PersonId {
  const val = localStorage.getItem(KEYS.activePerson);
  return val === 'partner' ? 'partner' : 'me';
}

export function saveActivePerson(person: PersonId) {
  localStorage.setItem(KEYS.activePerson, person);
}
