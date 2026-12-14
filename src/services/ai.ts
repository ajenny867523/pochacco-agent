import {
  ChatMessage,
  MemoryItem,
  PendingAction,
  PersonId,
  ReminderItem,
  ReminderTarget,
  SoulConfig,
} from '../types';

export interface AiReplyResult {
  text: string;
  action?: PendingAction;
  sources?: Array<{ title: string; url: string }>;
  tokensUsed: number;
  usedRealApi: boolean;
}

export interface AvailableModelInfo {
  id: string;
  displayName: string;
}

export function getEnvGeminiKey(): string {
  const k = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GEMINI_API_KEY;
  return (k || '').trim();
}

export function getEffectiveLocalKey(soul: SoulConfig): string {
  return soul.geminiApiKey.trim() || getEnvGeminiKey();
}

export async function checkCloudProxyAvailable(): Promise<boolean> {
  try {
    const res = await fetch('./api/chat', { method: 'GET' });
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

/**
 * Queries Google's free /v1beta/models endpoint (0 tokens) so the user can pick any stronger
 * live model that their API key actually supports!
 */
export async function fetchAvailableGeminiModels(
  soul: SoulConfig
): Promise<{ ok: boolean; models: AvailableModelInfo[]; error?: string }> {
  const key = getEffectiveLocalKey(soul);
  if (!key) {
    return { ok: false, models: [], error: '請先填入 Gemini API Key' };
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
    );
    const data = (await res.json().catch(() => ({}))) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, models: [], error: data.error?.message || `HTTP ${res.status}` };
    }
    const list = (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          /gemini/i.test(m.name) &&
          !/embedding|imagen|veo|aqa|tts|audio/i.test(m.name)
      )
      .map((m) => ({
        id: (m.name || '').replace(/^models\//, ''),
        displayName: m.displayName || (m.name || '').replace(/^models\//, ''),
      }))
      // Put newer Gemini 3.5 / 3.0 models at top
      .sort((a, b) => b.id.localeCompare(a.id));

    return { ok: true, models: list };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : '網路連線失敗',
    };
  }
}

export function formatTimeLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (isToday) return `今天 ${hh}:${mm}`;
  if (isTomorrow) return `明天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

/**
 * Perspective-aware display name:
 * - On girlfriend's phone (viewer = 'me'): 'me' -> '👩 我', 'partner' -> '🧑 男朋友' (or custom partnerName)
 * - On boyfriend's phone (viewer = 'partner'): 'partner' -> '🧑 我', 'me' -> '👩 女朋友' (or custom meName)
 */
export function personLabelForViewer(
  person: PersonId,
  viewer: PersonId,
  soul: SoulConfig
): string {
  const emoji = person === 'me' ? '👩' : '🧑';
  if (person === viewer) return `${emoji} 我`;
  const otherName =
    person === 'me'
      ? soul.meName && soul.meName !== '我'
        ? soul.meName
        : '女朋友'
      : soul.partnerName && soul.partnerName !== '我'
      ? soul.partnerName
      : '男朋友';
  return `${emoji} ${otherName}`;
}

export function targetLabelForViewer(
  target: ReminderTarget,
  viewer: PersonId,
  soul: SoulConfig
): string {
  if (target === 'both') return '💕 兩個人';
  return personLabelForViewer(target, viewer, soul);
}

export function targetLabel(target: ReminderTarget, soul: SoulConfig): string {
  if (target === 'both') return '兩個人';
  const girl = soul.meName && soul.meName !== '我' ? soul.meName : '女朋友';
  const boy = soul.partnerName && soul.partnerName !== '我' ? soul.partnerName : '男朋友';
  return target === 'me' ? girl : boy;
}

function detectTarget(input: string, activePerson: PersonId, soul: SoulConfig): ReminderTarget {
  if (/我們|兩人|兩個|一起|大家/.test(input)) return 'both';
  const partnerHints = [soul.partnerName, '男朋友', '男友', '老公', '另一半', '他', '她'].filter(Boolean);
  const meHints = [soul.meName, '女朋友', '女友', '老婆'].filter(Boolean);

  if (activePerson === 'me') {
    for (const h of partnerHints) {
      if (h !== soul.meName && input.includes(h)) return 'partner';
    }
    return 'me';
  } else {
    for (const h of meHints) {
      if (h !== soul.partnerName && input.includes(h)) return 'me';
    }
    return 'partner';
  }
}

export function parseChineseReminder(
  input: string,
  activePerson: PersonId,
  soul: SoulConfig
): PendingAction['reminderDraft'] | null {
  const hasReminderIntent = /提醒|叫我|叫他|叫她|鬧鐘|別忘|記得/.test(input);
  if (!hasReminderIntent) return null;

  const now = Date.now();
  let triggerAt: number | null = null;
  let cleaned = input;

  const secMatch = input.match(/(\d+)\s*秒(?:鐘)?(?:後|后)/);
  if (secMatch) {
    triggerAt = now + Math.max(5, Number(secMatch[1])) * 1000;
    cleaned = cleaned.replace(secMatch[0], '');
  }

  if (!triggerAt) {
    const minMatch = input.match(/(\d+)\s*分(?:鐘)?(?:後|后)/);
    if (minMatch) {
      triggerAt = now + Math.max(1, Number(minMatch[1])) * 60_000;
      cleaned = cleaned.replace(minMatch[0], '');
    }
  }

  if (!triggerAt) {
    if (/半小時(?:後|后)/.test(input)) {
      triggerAt = now + 30 * 60_000;
      cleaned = cleaned.replace(/半小時(?:後|后)/, '');
    } else {
      const hrMatch = input.match(/(\d+)\s*(?:個)?小時(?:後|后)/);
      if (hrMatch) {
        triggerAt = now + Math.max(1, Number(hrMatch[1])) * 3600_000;
        cleaned = cleaned.replace(hrMatch[0], '');
      }
    }
  }

  if (!triggerAt) {
    const dayOffset = /後天/.test(input)
      ? 2
      : /明天|明早|明晚/.test(input)
      ? 1
      : 0;

    const clockMatch = input.match(
      /(?:今天|明天|後天|今晚|明早|明晚)?\s*(早上|上午|清晨|中午|下午|傍晚|晚上|凌晨)?\s*(\d{1,2})\s*(?:[:：點時])\s*(\d{1,2}|半)?\s*分?/
    );
    if (clockMatch) {
      const period = clockMatch[1] || (input.includes('今晚') || input.includes('明晚') ? '晚上' : '');
      let hour = Number(clockMatch[2]);
      const rawMin = clockMatch[3];
      const minute = rawMin === '半' ? 30 : rawMin ? Number(rawMin) : 0;

      if ((period === '下午' || period === '傍晚' || period === '晚上') && hour < 12) {
        hour += 12;
      } else if (period === '中午' && hour < 11) {
        hour += 12;
      } else if (period === '凌晨' && hour === 12) {
        hour = 0;
      }

      const d = new Date();
      d.setDate(d.getDate() + dayOffset);
      d.setHours(hour, minute, 0, 0);
      if (dayOffset === 0 && d.getTime() <= now + 5000) {
        d.setDate(d.getDate() + 1);
      }
      triggerAt = d.getTime();
      cleaned = cleaned.replace(clockMatch[0], '');
    }
  }

  if (!triggerAt) {
    triggerAt = now + 10 * 60_000;
  }

  const target = detectTarget(input, activePerson, soul);

  cleaned = cleaned
    .replace(/^(請)?(幫我|幫我們|麻煩|可以|你可以)?/g, '')
    .replace(/(今天|明天|後天|今晚|明早|明晚|早上|上午|下午|晚上)/g, '')
    .replace(/(提醒|叫)(我|他|她|我們|男朋友|男友|女友|女朋友)?/g, '')
    .replace(new RegExp(soul.partnerName, 'g'), '')
    .replace(/^[，,、。\s要去]+|[，,、。\s]+$/g, '')
    .trim();

  const title = cleaned || '帕恰恰的溫馨提醒';

  return { title, triggerAt, target };
}

export function parseCouplePing(
  input: string,
  activePerson: PersonId,
  soul: SoulConfig
): PendingAction['pingDraft'] | null {
  const defaultOther: ReminderTarget = activePerson === 'me' ? 'partner' : 'me';

  const resolveTarget = (rawTarget: string): ReminderTarget => {
    if (/兩個人|我們/.test(rawTarget)) return 'both';
    if (/女朋友|女友|老婆|女生/.test(rawTarget)) return 'me';
    if (/男朋友|男友|老公|男生/.test(rawTarget)) return 'partner';
    if (soul.meName && soul.meName !== '我' && rawTarget.includes(soul.meName)) return 'me';
    if (soul.partnerName && soul.partnerName !== '我' && rawTarget.includes(soul.partnerName)) {
      return 'partner';
    }
    return defaultOther;
  };

  // Pattern A: (anything)... 傳(送/訊息)「XXX」給(我女朋友|我男朋友|他|她|...)
  const p1 = input.match(
    /(?:傳送|傳訊息|傳訊|傳|發送|發|送)(?:個|一句)?[「『"'\s]*(.+?)[」』"'\s]*給\s*(?:我(?:的)?)?(女朋友|女友|老婆|男朋友|男友|老公|女生|男生|他|她|對方|寶貝|兩個人|我們|[^\s，,。！!]+)/
  );
  if (p1 && p1[1].trim() && !/提醒|鬧鐘/.test(input)) {
    return { to: resolveTarget(p1[2]), text: p1[1].trim() };
  }

  // Pattern B: 跟(女朋友|男朋友|他|她)說「XXX」 / 傳訊給他：XXX / 密他：XXX
  const p2 = input.match(
    /(?:跟|對|向|傳訊給|傳訊息給|密|告訴)\s*(?:我(?:的)?)?(女朋友|女友|老婆|男朋友|男友|老公|女生|男生|他|她|對方|寶貝|[^\s，,：:]+)\s*(?:說|講|[：:])\s*[「『"'\s]*(.+?)[」』"'\s]*$/
  );
  if (p2 && p2[2].trim() && !/提醒|鬧鐘/.test(input)) {
    return { to: resolveTarget(p2[1]), text: p2[2].trim() };
  }

  return null;
}

export function parseChineseMemory(input: string): PendingAction['memoryDraft'] | null {
  const memMatch = input.match(/^(?:請)?(?:幫我|幫我們)?(?:記住|記一下|記錄|筆記|寫下來|存起來)[：:，,\s]*(.+)/);
  if (!memMatch) return null;
  const content = memMatch[1].trim();
  if (!content) return null;

  let category: MemoryItem['category'] = 'note';
  if (/吃|餐廳|火鍋|燒肉|拉麵|咖啡|甜點|喝|壽司|美食/.test(content)) category = 'food';
  else if (/紀念日|生日|週年|約會|旅行|去玩|出國/.test(content)) category = 'date';
  else if (/買|待辦|要拿|準備|帶/.test(content)) category = 'todo';

  return { category, content };
}

// --- 100% Free Live Web Tools (Zero API Cost, Works on Gemini Free Tier!) ---

const TW_CITIES: Record<string, { name: string; lat: number; lon: number }> = {
  台北: { name: '台北市', lat: 25.033, lon: 121.5654 },
  臺北: { name: '台北市', lat: 25.033, lon: 121.5654 },
  新北: { name: '新北市', lat: 25.012, lon: 121.4657 },
  基隆: { name: '基隆市', lat: 25.1276, lon: 121.7392 },
  桃園: { name: '桃園市', lat: 24.9936, lon: 121.301 },
  新竹: { name: '新竹市', lat: 24.8138, lon: 120.9675 },
  苗栗: { name: '苗栗縣', lat: 24.5602, lon: 120.8214 },
  台中: { name: '台中市', lat: 24.1477, lon: 120.6736 },
  臺中: { name: '台中市', lat: 24.1477, lon: 120.6736 },
  彰化: { name: '彰化縣', lat: 24.0518, lon: 120.5161 },
  南投: { name: '南投縣', lat: 23.9609, lon: 120.9718 },
  雲林: { name: '雲林縣', lat: 23.7092, lon: 120.4313 },
  嘉義: { name: '嘉義市', lat: 23.4801, lon: 120.4491 },
  台南: { name: '台南市', lat: 22.9999, lon: 120.227 },
  臺南: { name: '台南市', lat: 22.9999, lon: 120.227 },
  高雄: { name: '高雄市', lat: 22.6273, lon: 120.3014 },
  屏東: { name: '屏東縣', lat: 22.5519, lon: 120.5487 },
  宜蘭: { name: '宜蘭縣', lat: 24.757, lon: 121.753 },
  花蓮: { name: '花蓮縣', lat: 23.9872, lon: 121.6015 },
  台東: { name: '台東縣', lat: 22.7583, lon: 121.1444 },
  臺東: { name: '台東縣', lat: 22.7583, lon: 121.1444 },
  澎湖: { name: '澎湖縣', lat: 23.5712, lon: 119.5793 },
  東京: { name: '東京', lat: 35.6762, lon: 139.6503 },
  大阪: { name: '大阪', lat: 34.6937, lon: 135.5023 },
  首爾: { name: '首爾', lat: 37.5665, lon: 126.978 },
};

function weatherCodeText(code: number): string {
  if (code === 0) return '晴朗無雲';
  if (code <= 3) return '多雲時晴';
  if (code <= 48) return '起霧陰天';
  if (code <= 57) return '毛毛雨';
  if (code <= 67) return '下雨';
  if (code <= 77) return '降雪';
  if (code <= 82) return '陣雨';
  return '雷陣雨';
}

async function fetchFreeLiveContext(
  input: string
): Promise<{ contextText: string; sources: Array<{ title: string; url: string }> }> {
  const sources: Array<{ title: string; url: string }> = [];
  const parts: string[] = [];

  // 1. Live Weather via free Open-Meteo API
  if (/天氣|氣溫|幾度|下雨|會不會冷|會不會熱|穿什麼|帶傘/.test(input)) {
    try {
      let target = TW_CITIES['台北'];
      for (const [key, val] of Object.entries(TW_CITIES)) {
        if (input.includes(key)) {
          target = val;
          break;
        }
      }
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${target.lat}&longitude=${target.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=3`;
      const res = await fetch(url);
      if (res.ok) {
        const w = (await res.json()) as {
          current?: {
            temperature_2m?: number;
            apparent_temperature?: number;
            relative_humidity_2m?: number;
            weather_code?: number;
          };
          daily?: {
            time?: string[];
            temperature_2m_max?: number[];
            temperature_2m_min?: number[];
            precipitation_probability_max?: number[];
            weather_code?: number[];
          };
        };
        const cur = w.current;
        const d = w.daily;
        const lines = [
          `【即時氣象資料：${target.name}】`,
          cur
            ? `目前：${weatherCodeText(cur.weather_code ?? 0)}，氣溫 ${cur.temperature_2m}°C（體感 ${cur.apparent_temperature}°C），濕度 ${cur.relative_humidity_2m}%`
            : '',
          d?.time?.[0]
            ? `今日（${d.time[0]}）：${weatherCodeText(d.weather_code?.[0] ?? 0)}，${d.temperature_2m_min?.[0]}°C～${d.temperature_2m_max?.[0]}°C，降雨機率 ${d.precipitation_probability_max?.[0]}%`
            : '',
          d?.time?.[1]
            ? `明日（${d.time[1]}）：${weatherCodeText(d.weather_code?.[1] ?? 0)}，${d.temperature_2m_min?.[1]}°C～${d.temperature_2m_max?.[1]}°C，降雨機率 ${d.precipitation_probability_max?.[1]}%`
            : '',
        ].filter(Boolean);
        parts.push(lines.join('\n'));
        sources.push({
          title: `Open-Meteo ${target.name}即時氣象`,
          url: `https://www.cwa.gov.tw/V8/C/`,
        });
      }
    } catch {
      // ignore network error
    }
  }

  // 2. Live Chinese Wikipedia lookup for factual / lookup queries
  if (/查一下|查詢|是什麼|是誰|介紹|哪裡|怎麼去|百科|資料/.test(input) && parts.length === 0) {
    try {
      const q = input
        .replace(/^(請)?(幫我|你可以)?(上網)?(查一下|查詢|查|搜尋|找一下)?/g, '')
        .replace(/(是什麼|是誰|的資料|嗎|呢|\?|？)$/g, '')
        .trim();
      if (q.length >= 2) {
        const searchRes = await fetch(
          `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            q
          )}&format=json&origin=*&srlimit=2`
        );
        if (searchRes.ok) {
          const sd = (await searchRes.json()) as {
            query?: { search?: Array<{ title?: string; snippet?: string }> };
          };
          const hits = sd.query?.search || [];
          if (hits.length > 0) {
            const summary = hits
              .map(
                (h) =>
                  `- ${h.title}：${(h.snippet || '').replace(/<[^>]+>/g, '')}`
              )
              .join('\n');
            parts.push(`【即時網路百科搜尋結果】\n${summary}`);
            const topTitle = hits[0].title || q;
            sources.push({
              title: `維基百科：${topTitle}`,
              url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(topTitle)}`,
            });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return { contextText: parts.join('\n\n'), sources };
}

function tonePrefix(soul: SoulConfig, activePerson: PersonId): { greet: string; end: string } {
  const name = activePerson === 'me' ? soul.meName : soul.partnerName;
  if (soul.tone === 'playful') {
    return { greet: `${name}～`, end: ` ${soul.catchphrase || '汪！'}` };
  }
  if (soul.tone === 'gentle') {
    return { greet: `${name}，`, end: ' 我都會幫你記著喔 💛' };
  }
  return { greet: `${name}：`, end: '' };
}

function buildSystemPrompt(
  soul: SoulConfig,
  activePerson: PersonId,
  memories: MemoryItem[],
  reminders: ReminderItem[],
  liveContext: string
): string {
  const speaker = activePerson === 'me' ? soul.meName : soul.partnerName;
  const partner = activePerson === 'me' ? soul.partnerName : soul.meName;
  const toneDesc =
    soul.tone === 'playful'
      ? `活潑撒嬌的帕恰狗狗狗口吻，親切可愛，偶爾自然帶入口頭禪「${soul.catchphrase}」。`
      : soul.tone === 'gentle'
      ? '溫柔暖心、細心體貼的專屬小夥伴語氣。'
      : '簡潔俐落、重點明確的私人助理語氣。';

  const memLines = memories
    .slice(0, 10)
    .map((m) => `- [${m.category}] ${m.content}`)
    .join('\n');

  const remLines = reminders
    .filter((r) => !r.completed)
    .slice(0, 6)
    .map((r) => `- ${formatTimeLabel(r.triggerAt)} 給${targetLabel(r.target, soul)}：${r.title}`)
    .join('\n');

  const nowLocal = new Date().toLocaleString('zh-TW', { hour12: false });

  return [
    `你是「${soul.agentName}」，給「${soul.meName}」和「${soul.partnerName}」兩人私密使用的專屬 3D 帕恰狗 AI 小助理。`,
    `目前說話者：「${speaker}」（另一半是「${partner}」）。`,
    `現在本地時間：${nowLocal}。`,
    `說話風格：${toneDesc}`,
    `回答原則：使用繁體中文，簡短溫暖好讀（適合手機螢幕閱讀），不要輸出 JSON 或程式碼區塊。`,
    liveContext ? `以下為剛剛即時上網抓到的最新資訊，請直接依據這些即時資料回答：\n${liveContext}` : '',
    memLines ? `兩人的共同記憶：\n${memLines}` : '',
    remLines ? `目前待辦提醒：\n${remLines}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
  usageMetadata?: { totalTokenCount?: number };
  error?: { message?: string; code?: number } | string;
}

async function callGeminiOnce(params: {
  model: string;
  localKey: string;
  cloudProxyReady: boolean;
  systemText: string;
  contents: Array<{ role: string; parts: Array<{ text: string }> }>;
  useGoogleGrounding: boolean;
}): Promise<{ ok: boolean; status: number; data: GeminiApiResponse; errorMsg?: string }> {
  const { model, localKey, cloudProxyReady, systemText, contents, useGoogleGrounding } = params;

  const payload: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents,
    generationConfig: {
      temperature: 0.72,
      maxOutputTokens: 480,
    },
  };
  if (useGoogleGrounding) {
    payload.tools = [{ google_search: {} }];
  }

  if (localKey) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(localKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = (await res.json().catch(() => ({}))) as GeminiApiResponse;
    if (!res.ok) {
      const msg =
        typeof data.error === 'string'
          ? data.error
          : data.error?.message || `HTTP ${res.status}`;
      return { ok: false, status: res.status, data, errorMsg: msg };
    }
    return { ok: true, status: res.status, data };
  }

  if (cloudProxyReady) {
    const res = await fetch('./api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, systemText, contents, useWebSearch: useGoogleGrounding }),
    });
    const data = (await res.json().catch(() => ({}))) as GeminiApiResponse;
    if (!res.ok) {
      const msg = typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
      return { ok: false, status: res.status, data, errorMsg: msg };
    }
    return { ok: true, status: res.status, data };
  }

  return { ok: false, status: 0, data: {}, errorMsg: '尚未設定 Gemini API Key' };
}

export async function testGeminiConnection(
  soul: SoulConfig,
  cloudProxyReady: boolean
): Promise<{ ok: boolean; message: string }> {
  const localKey = getEffectiveLocalKey(soul);
  const model = soul.geminiModel || 'gemini-3.5-flash-lite';

  try {
    const attempt = await callGeminiOnce({
      model,
      localKey,
      cloudProxyReady,
      systemText: '你是可愛小助理，簡短回應。',
      contents: [{ role: 'user', parts: [{ text: '打個招呼' }] }],
      useGoogleGrounding: false,
    });

    if (attempt.ok) {
      return { ok: true, message: `連線成功！已接通 ${model}` };
    }

    if (attempt.status === 503) {
      await new Promise((r) => setTimeout(r, 1200));
      const retry = await callGeminiOnce({
        model,
        localKey,
        cloudProxyReady,
        systemText: '簡短打招呼',
        contents: [{ role: 'user', parts: [{ text: '嗨' }] }],
        useGoogleGrounding: false,
      });
      if (retry.ok) {
        return { ok: true, message: `連線成功！已接通 ${model}` };
      }
    }

    return { ok: false, message: attempt.errorMsg || '連線失敗' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '網路連線異常',
    };
  }
}

export async function askPochacco(params: {
  input: string;
  soul: SoulConfig;
  activePerson: PersonId;
  history: ChatMessage[];
  memories: MemoryItem[];
  reminders: ReminderItem[];
  cloudProxyReady: boolean;
}): Promise<AiReplyResult> {
  const { input, soul, activePerson, history, memories, reminders, cloudProxyReady } = params;
  const trimmed = input.trim();

  const pingDraft = parseCouplePing(trimmed, activePerson, soul);
  const reminderDraft = !pingDraft ? parseChineseReminder(trimmed, activePerson, soul) : null;
  const memoryDraft = !pingDraft && !reminderDraft ? parseChineseMemory(trimmed) : null;

  let localAction: PendingAction | undefined;
  if (pingDraft) {
    localAction = {
      id: `act-${Date.now()}`,
      type: 'send_ping',
      status: 'pending',
      pingDraft,
    };
  } else if (reminderDraft) {
    localAction = {
      id: `act-${Date.now()}`,
      type: 'create_reminder',
      status: 'pending',
      reminderDraft,
    };
  } else if (memoryDraft) {
    localAction = {
      id: `act-${Date.now()}`,
      type: 'save_memory',
      status: 'pending',
      memoryDraft,
    };
  }

  const localKey = getEffectiveLocalKey(soul);
  const primaryModel = soul.geminiModel || 'gemini-3.5-flash-lite';

  // Super Token-Saver Fast-Path: handle love pings, reminders & memories locally with 0 API tokens!
  const { greet: fastGreet, end: fastEnd } = tonePrefix(soul, activePerson);
  if (pingDraft && localAction) {
    const who = targetLabelForViewer(pingDraft.to, activePerson, soul);
    const syncHint =
      soul.coupleSyncEnabled && soul.firebaseDbUrl && soul.coupleRoomCode
        ? `按下確認後，1 秒內「${who}」的手機正中間就會跳出大隻帕恰恰傳情喔！`
        : `（提醒：請先到右上角「設定」填好免費 Firebase 兩人房間網址，對方手機就能即時跳出大帕恰恰囉！）`;
    return {
      text: `${fastGreet}好甜喔💕！要我幫你把「${pingDraft.text}」隔空傳給「${who}」嗎？${syncHint}${fastEnd}`,
      action: localAction,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }
  if (reminderDraft && localAction) {
    const who = targetLabelForViewer(reminderDraft.target, activePerson, soul);
    return {
      text: `${fastGreet}我幫你整理好提醒囉（本機秒處理，0 Token）！時間到手機正中間跟三星手錶都會通知「${who}」～確認沒問題就點下方按鈕吧！${fastEnd}`,
      action: localAction,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }
  if (memoryDraft && localAction) {
    return {
      text: `${fastGreet}要把「${memoryDraft.content}」收進你們兩人的共同記憶小本本嗎？（本機秒處理，0 Token）點一下確認我就幫你記住！${fastEnd}`,
      action: localAction,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  if (localKey || cloudProxyReady) {
    try {
      // 1. Run 100% FREE live weather / wiki context fetcher BEFORE calling Gemini!
      const liveInfo =
        soul.enableWebSearch !== false
          ? await fetchFreeLiveContext(trimmed)
          : { contextText: '', sources: [] };

      const systemText = buildSystemPrompt(
        soul,
        activePerson,
        memories,
        reminders,
        liveInfo.contextText
      );
      const recentTurns = history.slice(-6).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }],
      }));
      const contents = [...recentTurns, { role: 'user', parts: [{ text: trimmed }] }];

      // IMPORTANT: Never attach paid-only google_search grounding tool on Free Tier
      // (it causes 429 "You exceeded your current quota" on every message!).
      // Instead we inject free real-time weather/web search context directly into systemText!
      let res = await callGeminiOnce({
        model: primaryModel,
        localKey,
        cloudProxyReady,
        systemText,
        contents,
        useGoogleGrounding: false,
      });

      // Retry gently on transient 503 high-demand spikes
      for (const delayMs of [1200, 2200]) {
        if (res.ok || res.status !== 503) break;
        await new Promise((r) => setTimeout(r, delayMs));
        res = await callGeminiOnce({
          model: primaryModel,
          localKey,
          cloudProxyReady,
          systemText,
          contents,
          useGoogleGrounding: false,
        });
      }

      if (!res.ok) {
        throw new Error(res.errorMsg || `HTTP ${res.status}`);
      }

      const candidate = res.data?.candidates?.[0];
      const replyText =
        candidate?.content?.parts
          ?.map((p) => p.text || '')
          .join('')
          .trim() || '汪！我剛剛走神了一下，可以再跟我說一次嗎？';

      const tokensUsed = Number(res.data?.usageMetadata?.totalTokenCount || 320);

      return {
        text: replyText,
        sources: liveInfo.sources.length > 0 ? liveInfo.sources : undefined,
        tokensUsed,
        usedRealApi: true,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '連線失敗';
      const friendly = /high demand|503|overloaded/i.test(message)
        ? 'Google 伺服器剛剛好多人同時連線，等 3 秒再傳一次就可以了喔！🐶'
        : /quota|rate-limit|429/i.test(message)
        ? '目前的 Gemini 模型觸發了每分鐘／每日免費限額，等 1 分鐘再試，或到設定按「讀取可用模型」切換別的模型喔！'
        : `連線 Gemini API 時遇到小狀況（${message}）。請到右上角「設定」點「測試連線」檢查喔！`;
      return {
        text: friendly,
        action: localAction,
        tokensUsed: 0,
        usedRealApi: false,
      };
    }
  }

  // Zero-Key Smart Demo Mode
  await new Promise((r) => setTimeout(r, 420));
  const { greet, end } = tonePrefix(soul, activePerson);

  if (/記了什麼|記得什麼|想吃|口袋名單|記憶|約會/.test(trimmed)) {
    if (memories.length === 0) {
      return {
        text: `${greet}記憶小本本目前還是空的喔！你可以跟我說「記住週末想去吃火鍋」來存第一筆。`,
        tokensUsed: 0,
        usedRealApi: false,
      };
    }
    const list = memories
      .slice(0, 5)
      .map((m) => `• ${m.content}`)
      .join('\n');
    return {
      text: `${greet}我翻了一下你們的共同記憶小本本，裡面有：\n${list}${end}`,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  if (/提醒|行程|待辦|鬧鐘/.test(trimmed)) {
    const activeRems = reminders.filter((r) => !r.completed);
    if (activeRems.length === 0) {
      return {
        text: `${greet}目前沒有待執行的提醒喔！試著跟我說「1 分鐘後提醒我喝水」或「明天早上 8 點提醒${soul.partnerName}帶傘」吧！`,
        tokensUsed: 0,
        usedRealApi: false,
      };
    }
    const list = activeRems
      .slice(0, 5)
      .map((r) => `• ${formatTimeLabel(r.triggerAt)}（給${targetLabel(r.target, soul)}）：${r.title}`)
      .join('\n');
    return {
      text: `${greet}目前排好的提醒在這裡：\n${list}${end}`,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  if (/你好|哈囉|早安|午安|晚安|嗨|hi|hello/i.test(trimmed)) {
    return {
      text: `${greet}我在這裡陪你唷🐶！隨時可以叫我設提醒、記下你們想去的地方，或在設定貼上 Gemini API Key 解鎖聯網問答～${end}`,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  return {
    text: `${greet}我現在是「免 Key 體驗模式」（0 Token 消耗），貼上 Gemini API Key 後就能上網查天氣與聊任何問題囉！${end}`,
    tokensUsed: 0,
    usedRealApi: false,
  };
}
