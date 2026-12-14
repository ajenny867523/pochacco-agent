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
  tokensUsed: number;
  usedRealApi: boolean;
}

interface StructuredGeminiOutput {
  reply?: string;
  intent?: 'none' | 'create_reminder' | 'save_memory';
  reminder?: {
    title?: string;
    isoTime?: string;
    offsetMinutes?: number;
    target?: ReminderTarget;
  };
  memory?: {
    category?: MemoryItem['category'];
    content?: string;
  };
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

  const nowIso = new Date().toISOString();
  const nowLocal = new Date().toLocaleString('zh-TW', { hour12: false });

  return [
    `你是「${soul.agentName}」，給「${soul.meName}」和「${soul.partnerName}」兩人私密使用的專屬 3D 帕恰狗 AI 小助理。`,
    `目前說話者：「${speaker}」（另一半是「${partner}」，activePerson="${activePerson}"）。`,
    `現在本地時間：${nowLocal}（ISO: ${nowIso}）。`,
    `說話風格：${toneDesc}`,
    `請一律回傳純 JSON（不要加 markdown 區塊），格式如下：`,
    `{"reply":"繁體中文簡短可愛回覆（適合手機閱讀）","intent":"none"|"create_reminder"|"save_memory","reminder":{"title":"提醒內容","offsetMinutes":10,"isoTime":"可選ISO時間","target":"me"|"partner"|"both"},"memory":{"category":"food"|"date"|"todo"|"note","content":"要記住的重點"}}`,
    `規則：`,
    `- 只有使用者明確想設定提醒/鬧鐘時 intent 才設為 "create_reminder"，並於 reply 請對方點下方確認按鈕。`,
    `- 只有使用者明確想記下某件喜好、餐廳、紀念日或待辦時 intent 才設為 "save_memory"。`,
    `- 一般問問題、聊天、查詢已存記憶或提醒時，intent 設為 "none"，並直接從以下資料或知識回答。`,
    memLines ? `兩人的共同記憶：\n${memLines}` : '',
    remLines ? `目前待辦提醒：\n${remLines}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function parseStructuredOutput(
  rawText: string,
  fallbackAction: PendingAction | undefined,
  activePerson: PersonId
): { reply: string; action?: PendingAction } {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as StructuredGeminiOutput;
    const reply = (parsed.reply || '').trim() || rawText;

    if (parsed.intent === 'create_reminder' && parsed.reminder?.title) {
      let triggerAt = Date.now() + 10 * 60_000;
      if (parsed.reminder.isoTime) {
        const ts = Date.parse(parsed.reminder.isoTime);
        if (!Number.isNaN(ts) && ts > Date.now() - 60_000) {
          triggerAt = ts;
        }
      } else if (typeof parsed.reminder.offsetMinutes === 'number' && parsed.reminder.offsetMinutes > 0) {
        triggerAt = Date.now() + parsed.reminder.offsetMinutes * 60_000;
      } else if (fallbackAction?.reminderDraft) {
        triggerAt = fallbackAction.reminderDraft.triggerAt;
      }

      const validTarget: ReminderTarget =
        parsed.reminder.target === 'me' ||
        parsed.reminder.target === 'partner' ||
        parsed.reminder.target === 'both'
          ? parsed.reminder.target
          : activePerson;

      return {
        reply,
        action: {
          id: `act-${Date.now()}`,
          type: 'create_reminder',
          status: 'pending',
          reminderDraft: {
            title: parsed.reminder.title.trim(),
            triggerAt,
            target: validTarget,
          },
        },
      };
    }

    if (parsed.intent === 'save_memory' && parsed.memory?.content) {
      const cat = parsed.memory.category;
      const validCat: MemoryItem['category'] =
        cat === 'food' || cat === 'date' || cat === 'todo' || cat === 'note' ? cat : 'note';
      return {
        reply,
        action: {
          id: `act-${Date.now()}`,
          type: 'save_memory',
          status: 'pending',
          memoryDraft: {
            category: validCat,
            content: parsed.memory.content.trim(),
          },
        },
      };
    }

    return { reply, action: fallbackAction };
  } catch {
    return { reply: rawText, action: fallbackAction };
  }
}

export async function testGeminiConnection(
  soul: SoulConfig,
  cloudProxyReady: boolean
): Promise<{ ok: boolean; message: string }> {
  const localKey = getEffectiveLocalKey(soul);
  const model = soul.geminiModel || 'gemini-3.5-flash-lite';

  try {
    if (localKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(localKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: '請用五個字打招呼' }] }],
            generationConfig: { maxOutputTokens: 32 },
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, message: data?.error?.message || `HTTP ${res.status}` };
      }
      return { ok: true, message: `連線成功！已接通 ${model}` };
    }

    if (cloudProxyReady) {
      const res = await fetch('./api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          contents: [{ role: 'user', parts: [{ text: '打個招呼' }] }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, message: data?.error || `HTTP ${res.status}` };
      }
      return { ok: true, message: `雲端代理連線成功（${model}）` };
    }

    return { ok: false, message: '尚未填入 Gemini API Key' };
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
  const model = soul.geminiModel || 'gemini-3.5-flash-lite';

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

      let data: {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { totalTokenCount?: number };
        error?: { message?: string } | string;
      };

      if (localKey) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(localKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemText }] },
              contents,
              generationConfig: {
                temperature: 0.72,
                maxOutputTokens: 420,
                responseMimeType: 'application/json',
              },
            }),
          }
        );
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg =
            typeof data.error === 'string'
              ? data.error
              : data.error?.message || `HTTP ${res.status}`;
          throw new Error(msg);
        }
      } else {
        const res = await fetch('./api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, systemText, contents }),
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
          throw new Error(msg);
        }
      }

      const rawText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('')
          .trim() || '汪！我剛剛走神了一下，可以再跟我說一次嗎？';

      const parsed = parseStructuredOutput(rawText, localAction, activePerson);
      const tokensUsed = Number(data?.usageMetadata?.totalTokenCount || 350);

      return {
        text: parsed.reply,
        action: parsed.action,
        tokensUsed,
        usedRealApi: true,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '連線失敗';
      return {
        text: `連線 Gemini API 時遇到小狀況（${message}）。請到右上角「設定」點「測試連線」檢查 API Key 或切換模型喔！`,
        action: localAction,
        tokensUsed: 0,
        usedRealApi: false,
      };
    }
  }

  // Zero-Key Smart Demo Mode
  await new Promise((r) => setTimeout(r, 420));
  const { greet, end } = tonePrefix(soul, activePerson);

  if (reminderDraft) {
    const who = targetLabel(reminderDraft.target, soul);
    return {
      text: `${greet}我幫你整理好提醒囉！時間到手機跟三星手錶都會通知「${who}」～確認沒問題就點下方按鈕吧！${end}`,
      action: localAction,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  if (memoryDraft) {
    return {
      text: `${greet}要把「${memoryDraft.content}」收進你們兩人的共同記憶小本本嗎？點一下確認我就幫你好好記住！${end}`,
      action: localAction,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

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
      text: `${greet}我在這裡陪你唷🐶！隨時可以叫我設提醒、記下你們想去的地方，或在設定貼上 Gemini API Key 解鎖全能問答～${end}`,
      tokensUsed: 0,
      usedRealApi: false,
    };
  }

  return {
    text: `${greet}我現在是「免 Key 體驗模式」（0 Token 消耗），已經支援：\n1️⃣ 自然語言設提醒（例：10秒後提醒我測手錶）\n2️⃣ 儲存＆查詢兩人共同記憶（例：記住想吃拉麵）\n\n你已經拿到 Gemini API Key 的話，只要點右上角「設定」貼上去再按「測試連線」，我立刻就能變身完全體帕恰狗 AI 囉！${end}`,
    tokensUsed: 0,
    usedRealApi: false,
  };
}
