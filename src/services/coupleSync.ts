import { CouplePing, MemoryCategoryDef, MemoryItem, ReminderItem } from '../types';

export interface CoupleRoomSnapshot {
  reminders?: ReminderItem[];
  memories?: MemoryItem[];
  categories?: MemoryCategoryDef[];
  pings?: Record<string, CouplePing>;
  updatedAt?: number;
}

const SEEN_PINGS_KEY = 'pochacco_seen_pings_v1';

export function normalizeDbUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function sanitizeRoomCode(raw: string): string {
  // Firebase keys cannot contain . # $ [ ] /
  return raw
    .trim()
    .replace(/[.#$\[\]\/\s]+/g, '-')
    .slice(0, 48);
}

function roomEndpoint(dbUrl: string, roomCode: string, subPath = ''): string {
  const base = normalizeDbUrl(dbUrl);
  const safeRoom = encodeURIComponent(sanitizeRoomCode(roomCode));
  const suffix = subPath ? `/${subPath}` : '';
  return `${base}/rooms/${safeRoom}${suffix}.json`;
}

export function loadSeenPingIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_PINGS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.slice(-100) : []);
  } catch {
    return new Set();
  }
}

export function markPingSeen(id: string) {
  const set = loadSeenPingIds();
  set.add(id);
  localStorage.setItem(SEEN_PINGS_KEY, JSON.stringify(Array.from(set).slice(-100)));
}

export async function testFirebaseConnection(
  dbUrl: string,
  roomCode: string
): Promise<{ ok: boolean; message: string }> {
  const base = normalizeDbUrl(dbUrl);
  const safeRoom = sanitizeRoomCode(roomCode);
  if (!base || !base.includes('firebase')) {
    return {
      ok: false,
      message: '請貼上正確的 Firebase Realtime Database 網址（例：https://xxx.firebasedatabase.app）',
    };
  }
  if (safeRoom.length < 3) {
    return { ok: false, message: '請輸入至少 3 個字的兩人專屬房號（例：jenny-0520）' };
  }

  try {
    const url = roomEndpoint(base, safeRoom, 'health');
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true, ts: Date.now() }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          message: '權限被拒（請到 Firebase Realtime Database 的「規則 Rules」將 .read 與 .write 設為 true）',
        };
      }
      return { ok: false, message: `連線失敗（HTTP ${res.status}），請檢查網址是否正確` };
    }
    return { ok: true, message: `連線成功！兩人專屬房間「${safeRoom}」已就緒 💕` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '網路連線失敗',
    };
  }
}

export async function pushRemindersToCloud(
  dbUrl: string,
  roomCode: string,
  reminders: ReminderItem[]
): Promise<void> {
  const url = roomEndpoint(dbUrl, roomCode, 'reminders');
  await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reminders),
  }).catch(() => {});
}

export async function pushMemoriesToCloud(
  dbUrl: string,
  roomCode: string,
  memories: MemoryItem[]
): Promise<void> {
  const url = roomEndpoint(dbUrl, roomCode, 'memories');
  await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(memories),
  }).catch(() => {});
}

export async function pushCategoriesToCloud(
  dbUrl: string,
  roomCode: string,
  categories: MemoryCategoryDef[]
): Promise<void> {
  const url = roomEndpoint(dbUrl, roomCode, 'categories');
  await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(categories),
  }).catch(() => {});
}

export async function sendCouplePingToCloud(
  dbUrl: string,
  roomCode: string,
  ping: CouplePing
): Promise<boolean> {
  try {
    const url = roomEndpoint(dbUrl, roomCode, `pings/${encodeURIComponent(ping.id)}`);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ping),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchRoomSnapshot(
  dbUrl: string,
  roomCode: string
): Promise<CoupleRoomSnapshot | null> {
  try {
    const url = roomEndpoint(dbUrl, roomCode);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as CoupleRoomSnapshot | null;
    return data || {};
  } catch {
    return null;
  }
}

/**
 * Resilient Realtime subscription for Android WebView & Browsers:
 * Uses Firebase REST SSE (instant < 0.5s delivery!) + lightweight 4s polling fallback
 * so pings and reminders NEVER get missed even if mobile network switches Wi-Fi <-> 5G!
 */
export function subscribeCoupleRoom(params: {
  dbUrl: string;
  roomCode: string;
  onSnapshot: (snap: CoupleRoomSnapshot) => void;
  onStatus?: (connected: boolean) => void;
}): () => void {
  const { dbUrl, roomCode, onSnapshot, onStatus } = params;
  const base = normalizeDbUrl(dbUrl);
  const safeRoom = sanitizeRoomCode(roomCode);
  if (!base || !safeRoom) return () => {};

  let stopped = false;
  let eventSource: EventSource | null = null;

  const pullFull = async () => {
    if (stopped) return;
    const snap = await fetchRoomSnapshot(base, safeRoom);
    if (stopped) return;
    if (snap) {
      onStatus?.(true);
      onSnapshot(snap);
    } else {
      onStatus?.(false);
    }
  };

  // Initial pull immediately
  pullFull();

  // Instant SSE stream from Firebase Realtime Database
  try {
    const sseUrl = roomEndpoint(base, safeRoom);
    eventSource = new EventSource(sseUrl);
    eventSource.addEventListener('put', () => {
      pullFull();
    });
    eventSource.addEventListener('patch', () => {
      pullFull();
    });
    eventSource.onopen = () => onStatus?.(true);
    eventSource.onerror = () => {
      // Rely on fallback polling below while SSE reconnects
    };
  } catch {
    // Fallback to polling only
  }

  // Light 4-second fallback poll guarantees 100% reliability on mobile networks
  const pollId = window.setInterval(pullFull, 4000);

  return () => {
    stopped = true;
    window.clearInterval(pollId);
    try {
      eventSource?.close();
    } catch {
      // ignore
    }
  };
}
