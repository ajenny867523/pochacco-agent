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

export function targetLabel(target: ReminderTarget, soul: SoulConfig): string {
  if (target === 'both') return `${soul.meName}＆${soul.partnerName}`;
  return target === 'me' ? soul.meName : soul.partnerName;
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
  reminders: ReminderItem[]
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
    `回答原則：使用繁體中文，簡短好讀（適合手機螢幕閱讀），不要輸出 JSON 或程式碼區塊。`,
    soul.enableWebSearch
      ? '你已經開啟 Google 即時聯網搜尋功能，遇到需要最新資訊（天氣、餐廳、新聞、電影、價格、營業時間等）請直接上網搜尋並整理重點回覆！'
      : '',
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
  useWebSearch: boolean;
}): Promise<{ ok: boolean; status: number; data: GeminiApiResponse; errorMsg?: string }> {
  const { model, localKey, cloudProxyReady, systemText, contents, useWebSearch } = params;

  const payload: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents,
    generationConfig: {
      temperature: 0.72,
      maxOutputTokens: 480,
    },
  };
  if (useWebSearch) {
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
      body: JSON.stringify({ model, systemText, contents, useWebSearch }),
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
      useWebSearch: false,
    });

    if (attempt.ok) {
      return { ok: true, message: `連線成功！已接通 ${model}` };
    }

    // If primary model is experiencing temporary high demand, test fallback automatically
    if (attempt.status === 503 || attempt.status === 429) {
      const fallbackModel =
        model === 'gemini-3.5-flash-lite' ? 'gemini-2.5-flash-lite' : 'gemini-3.5-flash-lite';
      const fallback = await callGeminiOnce({
        model: fallbackModel,
        localKey,
        cloudProxyReady,
        systemText: '簡短打招呼',
        contents: [{ role: 'user', parts: [{ text: '嗨' }] }],
        useWebSearch: false,
      });
      if (fallback.ok) {
        return {
          ok: true,
          message: `金鑰有效！(${model} 目前高峰繁忙，聊天時會自動切換 ${fallbackModel} 備援)`,
        };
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

  const reminderDraft = parseChineseReminder(trimmed, activePerson, soul);
  const memoryDraft = !reminderDraft ? parseChineseMemory(trimmed) : null;

  let localAction: PendingAction | undefined;
  if (reminderDraft) {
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
  const fallbackModel =
    primaryModel === 'gemini-3.5-flash-lite' ? 'gemini-2.5-flash-lite' : 'gemini-3.5-flash-lite';

  // Super Token-Saver Fast-Path: handle clear reminder/memory commands locally with 0 API tokens!
  const { greet: fastGreet, end: fastEnd } = tonePrefix(soul, activePerson);
  if (reminderDraft && localAction) {
    const who = targetLabel(reminderDraft.target, soul);
    return {
      text: `${fastGreet}我幫你整理好提醒囉（本機秒處理，0 Token）！時間到手機跟三星手錶都會通知「${who}」～確認沒問題就點下方按鈕吧！${fastEnd}`,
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
      const systemText = buildSystemPrompt(soul, activePerson, memories, reminders);
      const recentTurns = history.slice(-6).map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text }],
      }));
      const contents = [...recentTurns, { role: 'user', parts: [{ text: trimmed }] }];
      const wantSearch = soul.enableWebSearch !== false;

      let res = await callGeminiOnce({
        model: primaryModel,
        localKey,
        cloudProxyReady,
        systemText,
        contents,
        useWebSearch: wantSearch,
      });

      // If google_search tool caused 400 on a specific model, retry cleanly without search tool
      if (!res.ok && res.status === 400 && wantSearch) {
        res = await callGeminiOnce({
          model: primaryModel,
          localKey,
          cloudProxyReady,
          systemText,
          contents,
          useWebSearch: false,
        });
      }

      // If temporary high demand (503/429), wait briefly and auto-fallback to backup model!
      if (!res.ok && (res.status === 503 || res.status === 429)) {
        await new Promise((r) => setTimeout(r, 900));
        res = await callGeminiOnce({
          model: fallbackModel,
          localKey,
          cloudProxyReady,
          systemText,
          contents,
          useWebSearch: wantSearch,
        });
        if (!res.ok && res.status === 400 && wantSearch) {
          res = await callGeminiOnce({
            model: fallbackModel,
            localKey,
            cloudProxyReady,
            systemText,
            contents,
            useWebSearch: false,
          });
        }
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

      const rawChunks = candidate?.groundingMetadata?.groundingChunks || [];
      const sources = rawChunks
        .map((c) => ({
          title: c.web?.title || '網頁來源',
          url: c.web?.uri || '',
        }))
        .filter((s) => Boolean(s.url))
        .slice(0, 3);

      const tokensUsed = Number(res.data?.usageMetadata?.totalTokenCount || 350);

      return {
        text: replyText,
        sources: sources.length > 0 ? sources : undefined,
        tokensUsed,
        usedRealApi: true,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '連線失敗';
      const friendly =
        /high demand|503|429|overloaded/i.test(message)
          ? 'Google 免費伺服器剛剛好多人同時在用（暫時尖峰壅塞），等 3 秒再傳一次就可以了喔！🐶'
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
    text: `${greet}我現在是「免 Key 體驗模式」（0 Token 消耗），已經支援：\n1️⃣ 自然語言設提醒（例：10秒後提醒我測手錶）\n2️⃣ 儲存＆查詢兩人共同記憶（例：記住想吃拉麵）\n\n貼上 Gemini API Key 後就能上網查資料、聊任何問題囉！${end}`,
    tokensUsed: 0,
    usedRealApi: false,
  };
}
