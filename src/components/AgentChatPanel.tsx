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
import { formatTimeLabel, targetLabel } from '../services/ai';
import { PochaccoStage } from './PochaccoStage';

interface AgentChatPanelProps {
  variant: 'bottom' | 'bubble';
  soul: SoulConfig;
  aiConnected: boolean;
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

const DEFAULT_CATEGORIES: MemoryCategoryDef[] = [
  { id: 'food', label: '🍽️ 美食' },
  { id: 'date', label: '💕 約會' },
  { id: 'todo', label: '🛍️ 待辦' },
  { id: 'note', label: '📝 筆記' },
];

function toDatetimeLocalValue(ts: number): string {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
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

  // Manual reminder form (supports both rich presets AND exact manual date/time!)
  const [remTitle, setRemTitle] = useState('');
  const [remPreset, setRemPreset] = useState('rel_10');
  const [remDateTime, setRemDateTime] = useState(() =>
    toDatetimeLocalValue(Date.now() + 10 * 60_000)
  );
  const [remTarget, setRemTarget] = useState<ReminderTarget>('me');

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
    if (preset !== 'custom') {
      setRemDateTime(toDatetimeLocalValue(computePresetTimestamp(preset)));
    }
  };

  const handleManualDateTimeChange = (val: string) => {
    setRemDateTime(val);
    setRemPreset('custom');
  };

  const handleAddReminderForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    let triggerAt: number;
    if (remPreset === 'custom') {
      const parsed = Date.parse(remDateTime);
      triggerAt = !Number.isNaN(parsed) ? parsed : Date.now() + 10 * 60_000;
    } else {
      triggerAt = computePresetTimestamp(remPreset);
    }
    onAddManualReminder(remTitle.trim(), triggerAt, remTarget);
    setRemTitle('');
    setRemDateTime(toDatetimeLocalValue(computePresetTimestamp(remPreset === 'custom' ? 'rel_10' : remPreset)));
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

  const quickPrompts = [
    '10秒後提醒我測手錶',
    `明天早上8點提醒${soul.partnerName}帶傘`,
    '記住我們想去吃燒肉',
    '我們記了什麼想吃的？',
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
            <div className="person-switch" title="切換目前說話的人">
              <button
                type="button"
                className={activePerson === 'me' ? 'active' : ''}
                onClick={() => onChangePerson('me')}
              >
                {soul.meName}
              </button>
              <button
                type="button"
                className={activePerson === 'partner' ? 'active' : ''}
                onClick={() => onChangePerson('partner')}
              >
                {soul.partnerName}
              </button>
            </div>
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
            height={isBottom ? 148 : 112}
            compact={!isBottom}
            onPoke={onPokePochacco}
          />
          <div className="pochacco-mood-caption">
            {mood === 'thinking'
              ? `${soul.agentName} 正在幫你想辦法...`
              : mood === 'reminding'
              ? '🔔 叮咚！有重要提醒時間到囉！'
              : mood === 'happy'
              ? `✨ ${soul.catchphrase}`
              : `點一下${soul.agentName}可以互動喔`}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="agent-tabs">
          <button
            type="button"
            className={tab === 'chat' ? 'active' : ''}
            onClick={() => setTab('chat')}
          >
            <MessageCircle size={15} />
            <span>對話</span>
          </button>
          <button
            type="button"
            className={tab === 'reminders' ? 'active' : ''}
            onClick={() => setTab('reminders')}
          >
            <Bell size={15} />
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
            <BookHeart size={15} />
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
                      {msg.sender === 'me' ? soul.meName : soul.partnerName}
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
                          {msg.action.type === 'create_reminder'
                            ? '帕恰恰確認卡片 · 設定提醒'
                            : '帕恰恰確認卡片 · 存入記憶'}
                        </span>
                      </div>

                      {msg.action.reminderDraft && (
                        <div className="sentinel-details">
                          <div className="sentinel-main">{msg.action.reminderDraft.title}</div>
                          <div className="sentinel-meta">
                            <span>
                              <Clock size={12} /> {formatTimeLabel(msg.action.reminderDraft.triggerAt)}
                            </span>
                            <span>
                              對象：{targetLabel(msg.action.reminderDraft.target, soul)}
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
                          {msg.action.status === 'confirmed' ? '✅ 已確認並執行！' : '已取消操作'}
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
              <select
                value={remPreset}
                onChange={(e) => handlePresetChange(e.target.value)}
              >
                <option value="rel_1">⏱️ 1 分鐘後</option>
                <option value="rel_5">⏱️ 5 分鐘後</option>
                <option value="rel_10">⏱️ 10 分鐘後</option>
                <option value="rel_15">⏱️ 15 分鐘後</option>
                <option value="rel_30">⏱️ 30 分鐘後</option>
                <option value="rel_60">⏱️ 1 小時後</option>
                <option value="rel_120">⏱️ 2 小時後</option>
                <option value="rel_180">⏱️ 3 小時後</option>
                <option value="tonight20">🌙 今晚 20:00</option>
                <option value="tonight22">🌙 今晚 22:00</option>
                <option value="tomorrow08">☀️ 明天早上 08:00</option>
                <option value="tomorrow12">☀️ 明天中午 12:00</option>
                <option value="tomorrow20">🌙 明天晚上 20:00</option>
                <option value="custom">📅 手動指定日期時間</option>
              </select>
              <select
                value={remTarget}
                onChange={(e) => setRemTarget(e.target.value as ReminderTarget)}
              >
                <option value="me">給 {soul.meName}</option>
                <option value="partner">給 {soul.partnerName}</option>
                <option value="both">給兩個人</option>
              </select>
            </div>
            <div className="mini-form-row datetime-row">
              <label className="datetime-field">
                <span>📅 指定日期幾點幾分</span>
                <input
                  type="datetime-local"
                  value={remDateTime}
                  onChange={(e) => handleManualDateTimeChange(e.target.value)}
                />
              </label>
              <button type="submit" className="btn-primary-sm">
                <Plus size={15} /> 加入
              </button>
            </div>
          </form>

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
                      <span className="pill-target">{targetLabel(r.target, soul)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn-muted"
                    onClick={() => onDeleteReminder(r.id)}
                    aria-label="刪除"
                  >
                    <Trash2 size={15} />
                  </button>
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
                    <button
                      type="button"
                      className="icon-btn-muted"
                      onClick={() => onDeleteReminder(r.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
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
              <select value={memCat} onChange={(e) => setMemCat(e.target.value)}>
                {allCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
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
                        <span>由 {m.createdBy === 'me' ? soul.meName : soul.partnerName} 記錄</span>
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
