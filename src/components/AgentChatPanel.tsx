import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookHeart,
  Check,
  CheckCircle2,
  Clock,
  MessageCircle,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Watch,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  MemoryCategoryDef,
  MemoryItem,
  PersonId,
  PochaccoMood,
  ReminderItem,
  ReminderTarget,
  SoulConfig,
} from '../types';
import {
  formatTimeLabel,
  personLabelForViewer,
  targetLabelForViewer,
} from '../services/ai';
import { PochaccoStage } from './PochaccoStage';
import { CustomSelect } from './CustomSelect';
import { DateTimePickerModal } from './DateTimePickerModal';

interface AgentChatPanelProps {
  variant: 'bottom' | 'bubble';
  soul: SoulConfig;
  aiConnected: boolean;
  coupleSynced: boolean;
  activePerson: PersonId;
  mood: PochaccoMood;
  messages: ChatMessage[];
  reminders: ReminderItem[];
  memories: MemoryItem[];
  isThinking: boolean;
  onChangePerson: (p: PersonId) => void;
  onSendMessage: (text: string) => void;
  onConfirmAction: (messageId: string) => void;
  onCancelAction: (messageId: string) => void;
  onAddManualReminder: (title: string, triggerAt: number, target: ReminderTarget) => void;
  onUpdateReminder: (
    id: string,
    patch: { title: string; triggerAt: number; target: ReminderTarget }
  ) => void;
  onToggleReminderDone: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onTestWatchReminder: () => void;
  onAddMemory: (category: string, content: string) => void;
  onDeleteMemory: (id: string) => void;
  onAddMemoryCategory: (label: string) => string;
  onDeleteMemoryCategory: (id: string) => void;
  onPokePochacco: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const POKE_PHRASES = [
  '汪！交給我處理～',
  '今天辛苦啦！',
  '帕恰恰隨時都在！',
  '今天過的開心嗎～',
  '來跟帕恰恰一起玩！',
  '想帕恰恰了嗎？',
  '尾巴搖搖～嘿嘿！',
];

const DEFAULT_CATEGORIES: MemoryCategoryDef[] = [
  { id: 'food', label: '🍽️ 美食' },
  { id: 'date', label: '💕 約會' },
  { id: 'todo', label: '🛍️ 待辦' },
  { id: 'note', label: '📝 筆記' },
];

const REMINDER_PRESET_OPTIONS = [
  { value: 'rel_1', label: '1 分鐘後' },
  { value: 'rel_5', label: '5 分鐘後' },
  { value: 'rel_10', label: '10 分鐘後' },
  { value: 'rel_15', label: '15 分鐘後' },
  { value: 'rel_30', label: '30 分鐘後' },
  { value: 'rel_60', label: '1 小時後' },
  { value: 'rel_120', label: '2 小時後' },
  { value: 'rel_180', label: '3 小時後' },
  { value: 'tonight20', label: '今晚 20:00' },
  { value: 'tonight22', label: '今晚 22:00' },
  { value: 'tomorrow08', label: '明天早上 08:00' },
  { value: 'tomorrow12', label: '明天中午 12:00' },
  { value: 'tomorrow20', label: '明天晚上 20:00' },
  { value: 'custom', label: '手動指定日期時間...' },
];

function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  const mm = d.getMonth() + 1;
  const dd = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}/${mm}/${dd} ${hh}:${min}`;
}

function computePresetTimestamp(preset: string): number {
  const now = Date.now();
  const relMatch = preset.match(/^rel_(\d+)$/);
  if (relMatch) {
    return now + Number(relMatch[1]) * 60_000;
  }
  const d = new Date();
  d.setSeconds(0, 0);
  if (preset === 'tonight20') {
    d.setHours(20, 0, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  if (preset === 'tonight22') {
    d.setHours(22, 0, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  if (preset === 'tomorrow08') {
    d.setDate(d.getDate() + 1);
    d.setHours(8, 0, 0, 0);
    return d.getTime();
  }
  if (preset === 'tomorrow12') {
    d.setDate(d.getDate() + 1);
    d.setHours(12, 0, 0, 0);
    return d.getTime();
  }
  if (preset === 'tomorrow20') {
    d.setDate(d.getDate() + 1);
    d.setHours(20, 0, 0, 0);
    return d.getTime();
  }
  return now + 10 * 60_000;
}

export const AgentChatPanel: React.FC<AgentChatPanelProps> = ({
  variant,
  soul,
  aiConnected,
  coupleSynced,
  activePerson,
  mood,
  messages,
  reminders,
  memories,
  isThinking,
  onChangePerson,
  onSendMessage,
  onConfirmAction,
  onCancelAction,
  onAddManualReminder,
  onUpdateReminder,
  onToggleReminderDone,
  onDeleteReminder,
  onTestWatchReminder,
  onAddMemory,
  onDeleteMemory,
  onAddMemoryCategory,
  onDeleteMemoryCategory,
  onPokePochacco,
  onOpenSettings,
  onClose,
}) => {
  const [tab, setTab] = useState<'chat' | 'reminders' | 'memories'>('chat');
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [isTypingFocused, setIsTypingFocused] = useState(false);
  const [pokePhrase, setPokePhrase] = useState<string>(POKE_PHRASES[0]);
  const [showPokeBubble, setShowPokeBubble] = useState(false);
  const pokeBubbleTimerRef = useRef<number | null>(null);

  const handlePochaccoTapped = () => {
    const candidates = POKE_PHRASES.filter((p) => p !== pokePhrase);
    const picked = candidates[Math.floor(Math.random() * candidates.length)] || POKE_PHRASES[0];
    setPokePhrase(picked);
    setShowPokeBubble(true);
    if (pokeBubbleTimerRef.current) window.clearTimeout(pokeBubbleTimerRef.current);
    pokeBubbleTimerRef.current = window.setTimeout(() => {
      setShowPokeBubble(false);
    }, 2600);
    onPokePochacco();
  };

  // Manual reminder form (supports both rich presets AND custom visual date/time picker!)
  const [remTitle, setRemTitle] = useState('');
  const [remPreset, setRemPreset] = useState('rel_10');
  const [remTimestamp, setRemTimestamp] = useState<number>(() => Date.now() + 10 * 60_000);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [remTarget, setRemTarget] = useState<ReminderTarget>(activePerson);

  // Edit existing reminder modal state
  const [editingRem, setEditingRem] = useState<ReminderItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTimestamp, setEditTimestamp] = useState<number>(() => Date.now() + 10 * 60_000);
  const [editTarget, setEditTarget] = useState<ReminderTarget>(activePerson);
  const [showEditDatePicker, setShowEditDatePicker] = useState(false);

  const openEditReminder = (r: ReminderItem) => {
    setEditingRem(r);
    setEditTitle(r.title);
    setEditTimestamp(r.triggerAt);
    setEditTarget(r.target);
    setShowEditDatePicker(false);
  };

  const handleSaveEditReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRem || !editTitle.trim()) return;
    onUpdateReminder(editingRem.id, {
      title: editTitle.trim(),
      triggerAt: editTimestamp,
      target: editTarget,
    });
    setEditingRem(null);
    setShowEditDatePicker(false);
  };

  useEffect(() => {
    setRemTarget(activePerson);
  }, [activePerson]);

  // Manual memory form + custom categories
  const allCategories: MemoryCategoryDef[] = [
    ...DEFAULT_CATEGORIES,
    ...(soul.customMemoryCategories || []),
  ];
  const categoryLabelOf = (id: string) =>
    allCategories.find((c) => c.id === id)?.label || `🏷️ ${id}`;

  const [memCat, setMemCat] = useState<string>('food');
  const [memFilter, setMemFilter] = useState<string>('all');
  const [memText, setMemText] = useState('');
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatInput, setNewCatInput] = useState('');

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isThinking, tab, isTypingFocused]);

  // Listen to native Android SpeechRecognizer callbacks when running inside APK overlay
  useEffect(() => {
    window.__onPochaccoVoiceResult = (text: string, isFinal: boolean) => {
      if (text) {
        setInput(text);
      }
      if (isFinal) {
        setIsListening(false);
        setVoiceHint(null);
      }
    };
    window.__onPochaccoVoiceState = (listening: boolean, errorMsg?: string) => {
      setIsListening(listening);
      if (errorMsg) {
        setVoiceHint(errorMsg);
        window.setTimeout(() => setVoiceHint(null), 3200);
      } else if (listening) {
        setVoiceHint('🎙️ 正在聽你說話...');
      } else {
        setVoiceHint(null);
      }
    };
    return () => {
      window.__onPochaccoVoiceResult = undefined;
      window.__onPochaccoVoiceState = undefined;
    };
  }, []);

  const activeReminders = reminders.filter((r) => !r.completed).sort((a, b) => a.triggerAt - b.triggerAt);
  const completedReminders = reminders.filter((r) => r.completed);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || isThinking) return;
    setInput('');
    onSendMessage(text);
  };

  const toggleVoiceInput = () => {
    // 1. Prefer native Android SpeechRecognizer inside our Samsung APK!
    if (window.PochaccoAndroid?.startVoiceInput) {
      if (isListening) {
        window.PochaccoAndroid.stopVoiceInput?.();
        setIsListening(false);
        setVoiceHint(null);
      } else {
        setVoiceHint('🎙️ 正在啟動語音辨識...');
        setIsListening(true);
        window.PochaccoAndroid.startVoiceInput();
      }
      return;
    }

    // 2. Fallback to browser Web Speech API (Chrome)
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceHint('請先更新安裝新版帕恰恰 APK，或在 Chrome 開啟即可使用語音輸入喔！');
      window.setTimeout(() => setVoiceHint(null), 3500);
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setVoiceHint(null);
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.lang = 'zh-TW';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setIsListening(false);
      setVoiceHint('語音辨識沒聽清楚，再試一次吧！');
      window.setTimeout(() => setVoiceHint(null), 2500);
    };
    rec.onend = () => {
      setIsListening(false);
      setVoiceHint(null);
    };
    recognitionRef.current = rec;
    setIsListening(true);
    setVoiceHint('🎙️ 正在聽你說話...');
    rec.start();
  };

  const handlePresetChange = (preset: string) => {
    setRemPreset(preset);
    if (preset === 'custom') {
      setShowDatePicker(true);
    } else {
      setRemTimestamp(computePresetTimestamp(preset));
    }
  };

  const handleDatePickerConfirm = (nextTs: number) => {
    setRemTimestamp(nextTs);
    setRemPreset('custom');
    setShowDatePicker(false);
  };

  const handleAddReminderForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    const triggerAt =
      remPreset === 'custom' ? remTimestamp : computePresetTimestamp(remPreset);
    onAddManualReminder(remTitle.trim(), triggerAt, remTarget);
    setRemTitle('');
    setRemTimestamp(computePresetTimestamp(remPreset === 'custom' ? 'rel_10' : remPreset));
  };

  const handleAddMemoryForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memText.trim()) return;
    onAddMemory(memCat, memText.trim());
    setMemText('');
  };

  const handleCreateCategory = () => {
    const clean = newCatInput.trim();
    if (!clean) return;
    const createdId = onAddMemoryCategory(clean);
    setMemCat(createdId);
    setNewCatInput('');
    setShowAddCat(false);
  };

  const otherRole: PersonId = activePerson === 'me' ? 'partner' : 'me';
  const otherPlainName =
    otherRole === 'me'
      ? soul.meName && soul.meName !== '我'
        ? soul.meName
        : '女朋友'
      : soul.partnerName && soul.partnerName !== '我'
      ? soul.partnerName
      : '男朋友';

  const quickPrompts = [
    `傳愛你給${otherPlainName}`,
    '10秒後提醒我測手錶',
    `明天早上8點提醒${otherPlainName}帶傘`,
    '今天台北天氣如何',
  ];

  const isBottom = variant === 'bottom';

  return (
    <div
      className={`agent-panel ${isBottom ? 'agent-panel-bottom' : 'agent-panel-bubble'} ${
        isTypingFocused ? 'is-keyboard-open' : ''
      }`}
    >
      {/* Peeking 3D Pochacco Header */}
      <div className={`agent-header ${isBottom ? 'is-peeking' : 'is-compact'}`}>
        {isBottom && <div className="sheet-grabber" onClick={onClose} />}

        <div className="agent-header-top">
          <div className="agent-identity-pill">
            <span className={`mode-dot ${aiConnected ? 'is-live' : 'is-demo'}`} />
            <span className="agent-title">{soul.agentName}</span>
            <span className="agent-badge">
              {aiConnected ? 'Gemini AI' : '免 Key 體驗'}
            </span>
          </div>

          <div className="agent-header-actions">
            <button
              type="button"
              className="my-role-pill"
              onClick={onOpenSettings}
              title="點此進入設定更改手機身分或同步設定"
            >
              {activePerson === 'me' ? '👩 我' : '🧑 我'}
            </button>
            <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="設定">
              <Settings size={17} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="收合">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className={`pochacco-hero-band ${isBottom ? 'hero-bottom' : 'hero-bubble'}`}>
          <PochaccoStage
            mood={mood}
            defaultPose={soul.defaultPose}
            theme={soul.theme}
            height={isBottom ? 104 : 92}
            compact={true}
            onPoke={handlePochaccoTapped}
          />
          {(showPokeBubble || mood === 'thinking' || mood === 'reminding') && (
            <div className="pochacco-side-bubble">
              {mood === 'thinking'
                ? '正在幫你想辦法...'
                : mood === 'reminding'
                ? '有提醒時間到囉！'
                : pokePhrase}
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="agent-tabs">
          <button
            type="button"
            className={tab === 'chat' ? 'active' : ''}
            onClick={() => setTab('chat')}
          >
            <MessageCircle size={13} />
            <span>對話</span>
          </button>
          <button
            type="button"
            className={tab === 'reminders' ? 'active' : ''}
            onClick={() => setTab('reminders')}
          >
            <Bell size={13} />
            <span>提醒</span>
            {activeReminders.length > 0 && (
              <span className="tab-count">{activeReminders.length}</span>
            )}
          </button>
          <button
            type="button"
            className={tab === 'memories' ? 'active' : ''}
            onClick={() => setTab('memories')}
          >
            <BookHeart size={13} />
            <span>記憶庫</span>
          </button>
        </div>
      </div>

      {/* Body Area */}
      {tab === 'chat' && (
        <div className="agent-chat-body">
          <div className="chat-scroll-area">
            {messages.map((msg) => (
              <div key={msg.id} className={`chat-row ${msg.role}`}>
                {msg.role === 'assistant' && (
                  <img
                    src="./assets/pochacco-avatar.png"
                    alt={soul.agentName}
                    className="chat-mini-avatar"
                  />
                )}
                <div className="chat-bubble-col">
                  {msg.role === 'user' && msg.sender && (
                    <span className="chat-sender-tag">
                      {personLabelForViewer(msg.sender, activePerson, soul)}
                    </span>
                  )}
                  <div className={`chat-bubble ${msg.role}`}>
                    {msg.text.split('\n').map((line, i) => (
                      <React.Fragment key={i}>
                        {line}
                        {i < msg.text.split('\n').length - 1 && <br />}
                      </React.Fragment>
                    ))}
                  </div>

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="source-chips">
                      {msg.sources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="source-chip"
                        >
                          🌐 {src.title}
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Sentinel-style Confirmation Card */}
                  {msg.action && (
                    <div className={`sentinel-card status-${msg.action.status}`}>
                      <div className="sentinel-header">
                        <Sparkles size={14} />
                        <span>
                          {msg.action.type === 'send_ping'
                            ? '帕恰恰隔空傳情'
                            : msg.action.type === 'create_reminder'
                            ? '帕恰恰確認卡片 · 設定提醒'
                            : '帕恰恰確認卡片 · 存入記憶'}
                        </span>
                      </div>

                      {msg.action.pingDraft && (
                        <div className="sentinel-details">
                          <div className="sentinel-main">「{msg.action.pingDraft.text}」</div>
                          <div className="sentinel-meta">
                            <span>送給：{targetLabelForViewer(msg.action.pingDraft.to, activePerson, soul)}</span>
                            <span>對方手機正中間會跳出大帕恰恰！</span>
                          </div>
                        </div>
                      )}

                      {msg.action.reminderDraft && (
                        <div className="sentinel-details">
                          <div className="sentinel-main">{msg.action.reminderDraft.title}</div>
                          <div className="sentinel-meta">
                            <span>
                              <Clock size={12} /> {formatTimeLabel(msg.action.reminderDraft.triggerAt)}
                            </span>
                            <span>
                              對象：{targetLabelForViewer(msg.action.reminderDraft.target, activePerson, soul)}
                            </span>
                          </div>
                        </div>
                      )}

                      {msg.action.memoryDraft && (
                        <div className="sentinel-details">
                          <div className="sentinel-main">{msg.action.memoryDraft.content}</div>
                          <div className="sentinel-meta">
                            <span>分類：{categoryLabelOf(msg.action.memoryDraft.category)}</span>
                          </div>
                        </div>
                      )}

                      {msg.action.status === 'pending' ? (
                        <div className="sentinel-actions">
                          <button
                            type="button"
                            className="btn-confirm"
                            onClick={() => onConfirmAction(msg.id)}
                          >
                            <Check size={14} /> 確認執行
                          </button>
                          <button
                            type="button"
                            className="btn-cancel"
                            onClick={() => onCancelAction(msg.id)}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="sentinel-done-label">
                          {msg.action.status === 'confirmed' ? '已確認並執行' : '已取消操作'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isThinking && (
              <div className="chat-row assistant">
                <img
                  src="./assets/pochacco-avatar.png"
                  alt={soul.agentName}
                  className="chat-mini-avatar"
                />
                <div className="chat-bubble assistant typing-dots">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="quick-chips">
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                className="quick-chip"
                onClick={() => onSendMessage(p)}
                disabled={isThinking}
              >
                {p}
              </button>
            ))}
          </div>

          {voiceHint && <div className="voice-status-bar">{voiceHint}</div>}

          <form className="chat-composer" onSubmit={handleSubmit}>
            <button
              type="button"
              className={`voice-btn ${isListening ? 'listening' : ''}`}
              onClick={toggleVoiceInput}
              title="語音輸入"
            >
              {isListening ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
            <input
              type="text"
              value={input}
              onFocus={() => setIsTypingFocused(true)}
              onBlur={() => setIsTypingFocused(false)}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`跟${soul.agentName}說點什麼或設提醒...`}
            />
            <button type="submit" className="send-btn" disabled={!input.trim() || isThinking}>
              <Send size={17} />
            </button>
          </form>
        </div>
      )}

      {tab === 'reminders' && (
        <div className="agent-sub-body">
          <div className="watch-test-banner">
            <div>
              <strong>三星手機 ⇄ Galaxy Watch 通知測試</strong>
              <p>點一下會在 5 秒後發送推播，鎖屏看手錶震動！</p>
            </div>
            <button type="button" className="btn-watch-test" onClick={onTestWatchReminder}>
              <Watch size={15} /> 5秒測試
            </button>
          </div>

          <form className="mini-form" onSubmit={handleAddReminderForm}>
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="新增提醒內容（例：買鮮奶、吃維他命）"
            />
            <div className="mini-form-row">
              <CustomSelect
                title="選擇快速提醒時間"
                value={remPreset}
                options={REMINDER_PRESET_OPTIONS}
                onChange={handlePresetChange}
              />
              <CustomSelect
                title="選擇提醒對象"
                value={remTarget}
                options={
                  activePerson === 'me'
                    ? [
                        { value: 'me', label: '👩 給我' },
                        { value: 'partner', label: `🧑 給${otherPlainName}` },
                        { value: 'both', label: '給兩個人' },
                      ]
                    : [
                        { value: 'partner', label: '🧑 給我' },
                        { value: 'me', label: `👩 給${otherPlainName}` },
                        { value: 'both', label: '給兩個人' },
                      ]
                }
                onChange={(v) => setRemTarget(v as ReminderTarget)}
              />
            </div>
            <div className="mini-form-row datetime-row">
              <button
                type="button"
                className="datetime-trigger-btn"
                onClick={() => setShowDatePicker(true)}
              >
                <span className="dt-trigger-caption">📅 點此手動調日期與幾點幾分</span>
                <strong>{formatFullDateTime(remTimestamp)}</strong>
              </button>
              <button type="submit" className="btn-primary-sm">
                <Plus size={15} /> 加入
              </button>
            </div>
          </form>

          {showDatePicker && (
            <DateTimePickerModal
              timestamp={remTimestamp}
              onConfirm={handleDatePickerConfirm}
              onClose={() => setShowDatePicker(false)}
            />
          )}

          <div className="sub-list">
            {activeReminders.length === 0 ? (
              <div className="empty-hint">目前沒有待辦提醒～也可以直接在對話叫{soul.agentName}設定！</div>
            ) : (
              activeReminders.map((r) => (
                <div key={r.id} className="item-card">
                  <button
                    type="button"
                    className="check-circle"
                    onClick={() => onToggleReminderDone(r.id)}
                    title="標記完成"
                  >
                    <CheckCircle2 size={18} />
                  </button>
                  <div className="item-info">
                    <div className="item-title">{r.title}</div>
                    <div className="item-sub">
                      <span>{formatTimeLabel(r.triggerAt)}</span>
                      <span className="pill-target">
                        {targetLabelForViewer(r.target, activePerson, soul)}
                      </span>
                    </div>
                  </div>
                  <div className="item-actions">
                    <button
                      type="button"
                      className="icon-btn-muted edit-rem-btn"
                      onClick={() => openEditReminder(r)}
                      aria-label="修改提醒"
                      title="修改內容與時間"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-muted"
                      onClick={() => onDeleteReminder(r.id)}
                      aria-label="刪除"
                      title="刪除"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))
            )}

            {completedReminders.length > 0 && (
              <>
                <div className="sub-divider">已完成</div>
                {completedReminders.slice(0, 6).map((r) => (
                  <div key={r.id} className="item-card is-done">
                    <button
                      type="button"
                      className="check-circle done"
                      onClick={() => onToggleReminderDone(r.id)}
                    >
                      <CheckCircle2 size={18} />
                    </button>
                    <div className="item-info">
                      <div className="item-title">{r.title}</div>
                      <div className="item-sub">{formatTimeLabel(r.triggerAt)}</div>
                    </div>
                    <div className="item-actions">
                      <button
                        type="button"
                        className="icon-btn-muted edit-rem-btn"
                        onClick={() => openEditReminder(r)}
                        aria-label="修改提醒"
                        title="修改內容與時間"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-muted"
                        onClick={() => onDeleteReminder(r.id)}
                        aria-label="刪除"
                        title="刪除"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {editingRem && (
            <div className="picker-backdrop" onClick={() => setEditingRem(null)}>
              <div
                className="picker-sheet edit-reminder-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="picker-header">
                  <span>修改提醒內容與時間</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setEditingRem(null)}
                    aria-label="關閉"
                  >
                    <X size={16} />
                  </button>
                </div>

                <form className="edit-rem-body" onSubmit={handleSaveEditReminder}>
                  <label className="edit-rem-field">
                    <span>提醒內容</span>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="輸入提醒內容"
                      autoFocus
                    />
                  </label>

                  <div className="edit-rem-field">
                    <span>提醒時間</span>
                    <button
                      type="button"
                      className="datetime-trigger-btn"
                      onClick={() => setShowEditDatePicker(true)}
                    >
                      <span className="dt-trigger-caption">點此調整日期與幾點幾分</span>
                      <strong>{formatFullDateTime(editTimestamp)}</strong>
                    </button>
                    <div className="dt-quick-row">
                      {[
                        { label: '+10 分', preset: 'rel_10' },
                        { label: '+1 小時', preset: 'rel_60' },
                        { label: '今晚 20:00', preset: 'tonight20' },
                        { label: '明早 08:00', preset: 'tomorrow08' },
                      ].map((q) => (
                        <button
                          key={q.preset}
                          type="button"
                          className="dt-chip"
                          onClick={() => setEditTimestamp(computePresetTimestamp(q.preset))}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="edit-rem-field">
                    <span>提醒對象</span>
                    <CustomSelect
                      title="選擇提醒對象"
                      value={editTarget}
                      options={
                        activePerson === 'me'
                          ? [
                              { value: 'me', label: '👩 給我' },
                              { value: 'partner', label: `🧑 給${otherPlainName}` },
                              { value: 'both', label: '給兩個人' },
                            ]
                          : [
                              { value: 'partner', label: '🧑 給我' },
                              { value: 'me', label: `👩 給${otherPlainName}` },
                              { value: 'both', label: '給兩個人' },
                            ]
                      }
                      onChange={(v) => setEditTarget(v as ReminderTarget)}
                    />
                  </div>

                  <div className="edit-rem-actions">
                    <button
                      type="button"
                      className="btn-cancel"
                      onClick={() => setEditingRem(null)}
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="btn-confirm"
                      disabled={!editTitle.trim()}
                    >
                      <Check size={15} /> 儲存修改
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {showEditDatePicker && (
            <DateTimePickerModal
              timestamp={editTimestamp}
              onConfirm={(nextTs) => {
                setEditTimestamp(nextTs);
                setShowEditDatePicker(false);
              }}
              onClose={() => setShowEditDatePicker(false)}
            />
          )}
        </div>
      )}

      {tab === 'memories' && (
        <div className="agent-sub-body">
          <form className="mini-form" onSubmit={handleAddMemoryForm}>
            <input
              type="text"
              value={memText}
              onChange={(e) => setMemText(e.target.value)}
              placeholder="記下想吃的店、紀念日或兩人的秘密..."
            />
            <div className="mini-form-row">
              <CustomSelect
                title="選擇記憶庫分類"
                value={memCat}
                options={allCategories.map((c) => ({ value: c.id, label: c.label }))}
                onChange={setMemCat}
              />
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={() => setShowAddCat((v) => !v)}
              >
                {showAddCat ? '收合' : '+ 新增分類'}
              </button>
              <button type="submit" className="btn-primary-sm">
                <Plus size={15} /> 存起來
              </button>
            </div>

            {showAddCat && (
              <div className="mini-form-row add-cat-row">
                <input
                  type="text"
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                  placeholder="輸入新欄位名稱（例：🎁 禮物、✈️ 旅遊）"
                />
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={handleCreateCategory}
                >
                  新增
                </button>
              </div>
            )}
          </form>

          {/* Filter pills by category (tap × on custom categories to remove) */}
          <div className="cat-filter-bar">
            <button
              type="button"
              className={`cat-filter-pill ${memFilter === 'all' ? 'active' : ''}`}
              onClick={() => setMemFilter('all')}
            >
              全部 ({memories.length})
            </button>
            {allCategories.map((c) => (
              <span
                key={c.id}
                className={`cat-filter-pill ${memFilter === c.id ? 'active' : ''}`}
                onClick={() => setMemFilter(c.id)}
              >
                {c.label}
                {c.custom && (
                  <button
                    type="button"
                    className="cat-del-x"
                    title="刪除此自訂分類"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (memFilter === c.id) setMemFilter('all');
                      if (memCat === c.id) setMemCat('food');
                      onDeleteMemoryCategory(c.id);
                    }}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>

          <div className="sub-list">
            {memories.filter((m) => memFilter === 'all' || m.category === memFilter).length === 0 ? (
              <div className="empty-hint">這個分類還沒有記憶，快幫兩人存第一筆吧！</div>
            ) : (
              memories
                .filter((m) => memFilter === 'all' || m.category === memFilter)
                .map((m) => (
                  <div key={m.id} className="item-card">
                    <div className="item-info">
                      <div className="item-sub">
                        <span className="pill-cat">{categoryLabelOf(m.category)}</span>
                        <span>由 {personLabelForViewer(m.createdBy, activePerson, soul)} 記錄</span>
                      </div>
                      <div className="item-title">{m.content}</div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn-muted"
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label="刪除"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
