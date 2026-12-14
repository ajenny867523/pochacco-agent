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
  onAddMemory: (category: MemoryItem['category'], content: string) => void;
  onDeleteMemory: (id: string) => void;
  onPokePochacco: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<MemoryItem['category'], string> = {
  food: '🍽️ 美食',
  date: '💕 約會',
  todo: '🛍️ 待辦',
  note: '📝 筆記',
};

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
  onPokePochacco,
  onOpenSettings,
  onClose,
}) => {
  const [tab, setTab] = useState<'chat' | 'reminders' | 'memories'>('chat');
  const [input, setInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [isTypingFocused, setIsTypingFocused] = useState(false);

  // Manual reminder form
  const [remTitle, setRemTitle] = useState('');
  const [remMinutes, setRemMinutes] = useState('10');
  const [remTarget, setRemTarget] = useState<ReminderTarget>('me');

  // Manual memory form
  const [memCat, setMemCat] = useState<MemoryItem['category']>('food');
  const [memText, setMemText] = useState('');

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

  const handleAddReminderForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    const mins = Math.max(1, Number(remMinutes) || 10);
    onAddManualReminder(remTitle.trim(), Date.now() + mins * 60_000, remTarget);
    setRemTitle('');
  };

  const handleAddMemoryForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memText.trim()) return;
    onAddMemory(memCat, memText.trim());
    setMemText('');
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
                            <span>分類：{CATEGORY_LABELS[msg.action.memoryDraft.category]}</span>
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
              placeholder="新增提醒內容（例：買鮮奶）"
            />
            <div className="mini-form-row">
              <select value={remMinutes} onChange={(e) => setRemMinutes(e.target.value)}>
                <option value="1">1 分鐘後</option>
                <option value="5">5 分鐘後</option>
                <option value="10">10 分鐘後</option>
                <option value="30">30 分鐘後</option>
                <option value="60">1 小時後</option>
              </select>
              <select
                value={remTarget}
                onChange={(e) => setRemTarget(e.target.value as ReminderTarget)}
              >
                <option value="me">給 {soul.meName}</option>
                <option value="partner">給 {soul.partnerName}</option>
                <option value="both">給兩個人</option>
              </select>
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
              <select
                value={memCat}
                onChange={(e) => setMemCat(e.target.value as MemoryItem['category'])}
              >
                <option value="food">🍽️ 美食</option>
                <option value="date">💕 約會</option>
                <option value="todo">🛍️ 待辦</option>
                <option value="note">📝 筆記</option>
              </select>
              <button type="submit" className="btn-primary-sm">
                <Plus size={15} /> 存起來
              </button>
            </div>
          </form>

          <div className="sub-list">
            {memories.length === 0 ? (
              <div className="empty-hint">還沒有共同記憶，快幫兩人存第一筆吧！</div>
            ) : (
              memories.map((m) => (
                <div key={m.id} className="item-card">
                  <div className="item-info">
                    <div className="item-sub">
                      <span className="pill-cat">{CATEGORY_LABELS[m.category]}</span>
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
