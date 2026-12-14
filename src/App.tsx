import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronUp,
  Download,
  Lock,
  MessageCircleHeart,
  Settings,
  Sparkles,
  Watch,
  X,
} from 'lucide-react';
import {
  ActivePopupMode,
  ChatMessage,
  MemoryItem,
  PersonId,
  PochaccoMood,
  ReminderItem,
  ReminderTarget,
  SoulConfig,
} from './types';
import {
  createInitialMessages,
  loadActivePerson,
  loadMemories,
  loadMessages,
  loadReminders,
  loadSoul,
  saveActivePerson,
  saveMemories,
  saveMessages,
  saveReminders,
  saveSoul,
} from './utils/storage';
import {
  getNotificationPermission,
  NotifyPermission,
  registerServiceWorker,
  requestNotificationPermission,
  sendPochaccoNotification,
} from './utils/notifications';
import {
  askPochacco,
  checkCloudProxyAvailable,
  formatTimeLabel,
  getEffectiveLocalKey,
  targetLabel,
} from './services/ai';
import { FloatingPochaccoBubble } from './components/FloatingPochaccoBubble';
import { AgentChatPanel } from './components/AgentChatPanel';
import { SoulSettingsModal } from './components/SoulSettingsModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const [soul, setSoul] = useState<SoulConfig>(() => loadSoul());
  const [activePerson, setActivePerson] = useState<PersonId>(() => loadActivePerson());
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages(loadSoul().agentName));
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadReminders());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());

  const embedMode = useMemo<'none' | 'bottom' | 'bubble'>(() => {
    if (typeof window === 'undefined') return 'none';
    const param = new URLSearchParams(window.location.search).get('embed');
    if (param === 'bubble') return 'bubble';
    if (param === 'bottom') return 'bottom';
    return 'none';
  }, []);

  const [popupMode, setPopupMode] = useState<ActivePopupMode>(() =>
    embedMode === 'bubble' ? 'bubble' : 'bottom'
  );
  const [showSettings, setShowSettings] = useState(false);
  const [mood, setMood] = useState<PochaccoMood>('idle');
  const [isThinking, setIsThinking] = useState(false);
  const [notifyPerm, setNotifyPerm] = useState<NotifyPermission>(() => getNotificationPermission());
  const [cloudProxyReady, setCloudProxyReady] = useState(false);
  const [alertBanner, setAlertBanner] = useState<{ title: string; body: string } | null>(null);
  const [nowClock, setNowClock] = useState(() => new Date());
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalledApp, setIsInstalledApp] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(display-mode: standalone)').matches
  );
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  // Optional 4-digit private PIN lock
  const [unlocked, setUnlocked] = useState<boolean>(() => !loadSoul().pinEnabled);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  const moodResetTimer = useRef<number | null>(null);

  // Register Service Worker, detect cloud Gemini proxy & listen for Android PWA install prompt
  useEffect(() => {
    registerServiceWorker();
    checkCloudProxyAvailable().then(setCloudProxyReady);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalledApp(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallToHome = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalledApp(true);
        setInstallPrompt(null);
      }
      return;
    }
    setShowInstallHelp(true);
  };

  const aiConnected = Boolean(getEffectiveLocalKey(soul) || cloudProxyReady);

  // Persist states & sync theme to native Android top bar / reminder popup!
  useEffect(() => {
    saveSoul(soul);
    if (typeof window !== 'undefined' && window.PochaccoAndroid?.setTheme) {
      try {
        window.PochaccoAndroid.setTheme(soul.theme);
      } catch {
        // ignore
      }
    }
  }, [soul]);
  useEffect(() => saveActivePerson(activePerson), [activePerson]);
  useEffect(() => saveMessages(messages), [messages]);
  useEffect(() => saveReminders(reminders), [reminders]);
  useEffect(() => saveMemories(memories), [memories]);

  // Live clock for cozy Samsung home hub background
  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // If user turns off the currently open popup mode, close it gracefully
  useEffect(() => {
    if (popupMode === 'bubble' && !soul.floatingBubbleEnabled) {
      setPopupMode('none');
    } else if (popupMode === 'bottom' && !soul.bottomSheetEnabled) {
      setPopupMode('none');
    }
  }, [popupMode, soul.floatingBubbleEnabled, soul.bottomSheetEnabled]);

  const setTemporaryMood = (next: PochaccoMood, durationMs = 2600) => {
    setMood(next);
    if (moodResetTimer.current) window.clearTimeout(moodResetTimer.current);
    moodResetTimer.current = window.setTimeout(() => {
      setMood('idle');
    }, durationMs);
  };

  // Reminder polling engine (fires real Web Push / Android + Samsung Watch notifications!)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      setReminders((prev) => {
        let changed = false;
        const dueList: ReminderItem[] = [];
        const updated = prev.map((r) => {
          if (!r.completed && !r.notified && r.triggerAt <= now) {
            changed = true;
            dueList.push(r);
            return { ...r, notified: true };
          }
          return r;
        });

        if (dueList.length > 0) {
          dueList.forEach((item) => {
            const who = targetLabel(item.target, soul);
            const title = `🐶 ${soul.agentName}提醒（給 ${who}）`;
            const body = item.title;
            sendPochaccoNotification(title, body);
            setAlertBanner({ title, body });
            setTemporaryMood('reminding', 5500);
          });
        }
        return changed ? updated : prev;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [soul]);

  const activeReminders = useMemo(
    () => reminders.filter((r) => !r.completed).sort((a, b) => a.triggerAt - b.triggerAt),
    [reminders]
  );

  const handleUpdateSoul = (patch: Partial<SoulConfig>) => {
    setSoul((prev) => ({ ...prev, ...patch }));
  };

  const handleRequestNotify = async () => {
    const perm = await requestNotificationPermission();
    setNotifyPerm(perm);
  };

  const handleSendRef = useRef<(text: string) => void>(() => {});

  const handleSendMessage = async (text: string) => {
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      sender: activePerson,
      text,
      timestamp: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsThinking(true);
    setMood('thinking');

    const reply = await askPochacco({
      input: text,
      soul,
      activePerson,
      history: nextHistory,
      memories,
      reminders,
      cloudProxyReady,
    });

    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: reply.text,
      timestamp: Date.now(),
      action: reply.action,
      sources: reply.sources,
      tokensUsed: reply.tokensUsed,
    };

    setMessages((prev) => [...prev, botMsg]);
    setIsThinking(false);
    setTemporaryMood('happy', 2400);

    if (reply.tokensUsed > 0) {
      setSoul((prev) => ({
        ...prev,
        estimatedTokensUsed: prev.estimatedTokensUsed + reply.tokensUsed,
      }));
    }
  };

  useEffect(() => {
    handleSendRef.current = handleSendMessage;
  });

  // Allow native Android bottom "Hold to Talk" bar to auto-send spoken text the instant chat pops up!
  useEffect(() => {
    window.__onPochaccoAutoSend = (spokenText: string) => {
      if (spokenText && spokenText.trim()) {
        handleSendRef.current(spokenText.trim());
      }
    };
    return () => {
      window.__onPochaccoAutoSend = undefined;
    };
  }, []);

  const handleConfirmAction = async (messageId: string) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.action || targetMsg.action.status !== 'pending') return;

    const act = targetMsg.action;

    if (act.type === 'create_reminder' && act.reminderDraft) {
      if (notifyPerm === 'default') {
        const perm = await requestNotificationPermission();
        setNotifyPerm(perm);
      }
      const newRem: ReminderItem = {
        id: `rem-${Date.now()}`,
        title: act.reminderDraft.title,
        triggerAt: act.reminderDraft.triggerAt,
        target: act.reminderDraft.target,
        createdBy: activePerson,
        completed: false,
        notified: false,
        createdAt: Date.now(),
      };
      setReminders((prev) => [newRem, ...prev]);
      setTemporaryMood('happy', 2600);
    } else if (act.type === 'save_memory' && act.memoryDraft) {
      const newMem: MemoryItem = {
        id: `mem-${Date.now()}`,
        category: act.memoryDraft.category,
        content: act.memoryDraft.content,
        createdBy: activePerson,
        createdAt: Date.now(),
      };
      setMemories((prev) => [newMem, ...prev]);
      setTemporaryMood('happy', 2400);
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.action
          ? { ...m, action: { ...m.action, status: 'confirmed' } }
          : m
      )
    );
  };

  const handleCancelAction = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.action
          ? { ...m, action: { ...m.action, status: 'cancelled' } }
          : m
      )
    );
  };

  const handleAddManualReminder = async (
    title: string,
    triggerAt: number,
    target: ReminderTarget
  ) => {
    if (notifyPerm === 'default') {
      const perm = await requestNotificationPermission();
      setNotifyPerm(perm);
    }
    const newRem: ReminderItem = {
      id: `rem-${Date.now()}`,
      title,
      triggerAt,
      target,
      createdBy: activePerson,
      completed: false,
      notified: false,
      createdAt: Date.now(),
    };
    setReminders((prev) => [newRem, ...prev]);
    setTemporaryMood('happy', 1800);
  };

  const handleTestWatchReminder = async () => {
    if (notifyPerm === 'default') {
      const perm = await requestNotificationPermission();
      setNotifyPerm(perm);
    }
    const testRem: ReminderItem = {
      id: `rem-test-${Date.now()}`,
      title: `三星手錶連動測試成功！${soul.catchphrase}`,
      triggerAt: Date.now() + 5000,
      target: activePerson,
      createdBy: activePerson,
      completed: false,
      notified: false,
      createdAt: Date.now(),
    };
    setReminders((prev) => [testRem, ...prev]);
    setAlertBanner({
      title: '⌚ 5 秒測試已排程！',
      body: '現在可以先把手機鎖屏，5 秒後帕恰恰會發通知到手機與三星手錶～',
    });
    setTimeout(() => setAlertBanner(null), 4200);
  };

  const handleToggleReminderDone = (id: string) => {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
    );
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const handleAddMemory = (category: string, content: string) => {
    const item: MemoryItem = {
      id: `mem-${Date.now()}`,
      category,
      content,
      createdBy: activePerson,
      createdAt: Date.now(),
    };
    setMemories((prev) => [item, ...prev]);
    setTemporaryMood('happy', 1800);
  };

  const handleDeleteMemory = (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const handleAddMemoryCategory = (label: string): string => {
    const id = `cat_${Date.now()}`;
    const hasEmoji = /\p{Emoji}/u.test(label);
    const formatted = hasEmoji ? label : `🏷️ ${label}`;
    setSoul((prev) => ({
      ...prev,
      customMemoryCategories: [
        ...(prev.customMemoryCategories || []),
        { id, label: formatted, custom: true },
      ],
    }));
    return id;
  };

  const handleDeleteMemoryCategory = (id: string) => {
    setSoul((prev) => ({
      ...prev,
      customMemoryCategories: (prev.customMemoryCategories || []).filter((c) => c.id !== id),
    }));
  };

  const handleClearChat = () => {
    setMessages(createInitialMessages(soul.agentName));
    setShowSettings(false);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === soul.pinCode) {
      setUnlocked(true);
      setPinError(false);
      setPinInput('');
    } else {
      setPinError(true);
      setPinInput('');
    }
  };

  const timeStr = `${String(nowClock.getHours()).padStart(2, '0')}:${String(
    nowClock.getMinutes()
  ).padStart(2, '0')}`;
  const dateStr = nowClock.toLocaleDateString('zh-TW', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });

  if (!unlocked) {
    return (
      <div className={`app-shell theme-${soul.theme}`}>
        <div className="pin-lock-screen">
          <img src="./assets/pochacco-avatar.png" alt={soul.agentName} className="pin-avatar" />
          <h1>{soul.agentName} 的私密小窩</h1>
          <p>請輸入你們兩人的 4 碼專屬密碼</p>
          <form onSubmit={handlePinSubmit} className="pin-form">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinInput}
              onChange={(e) => {
                setPinError(false);
                setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
              }}
              placeholder="••••"
              autoFocus
            />
            <button type="submit" className="btn-unlock">
              <Lock size={16} /> 解鎖進入
            </button>
          </form>
          {pinError && <span className="pin-error">密碼不對喔，再試一次！</span>}
        </div>
      </div>
    );
  }

  // When embedded inside the native Android APK floating window, render ONLY the crisp chat panel!
  if (embedMode !== 'none') {
    return (
      <div className={`app-shell embed-shell theme-${soul.theme}`}>
        {alertBanner && (
          <div className="watch-alert-toast" onClick={() => setAlertBanner(null)}>
            <img src="./assets/pochacco-avatar.png" alt="" className="toast-avatar" />
            <div className="toast-text">
              <strong>{alertBanner.title}</strong>
              <span>{alertBanner.body}</span>
            </div>
          </div>
        )}

        <AgentChatPanel
          variant={embedMode}
          soul={soul}
          aiConnected={aiConnected}
          activePerson={activePerson}
          mood={mood}
          messages={messages}
          reminders={reminders}
          memories={memories}
          isThinking={isThinking}
          onChangePerson={setActivePerson}
          onSendMessage={handleSendMessage}
          onConfirmAction={handleConfirmAction}
          onCancelAction={handleCancelAction}
          onAddManualReminder={handleAddManualReminder}
          onToggleReminderDone={handleToggleReminderDone}
          onDeleteReminder={handleDeleteReminder}
          onTestWatchReminder={handleTestWatchReminder}
          onAddMemory={handleAddMemory}
          onDeleteMemory={handleDeleteMemory}
          onAddMemoryCategory={handleAddMemoryCategory}
          onDeleteMemoryCategory={handleDeleteMemoryCategory}
          onPokePochacco={() => setTemporaryMood('happy', 1600)}
          onOpenSettings={() => setShowSettings(true)}
          onClose={() => {
            if (window.PochaccoAndroid?.closeOverlay) {
              window.PochaccoAndroid.closeOverlay();
            }
          }}
        />

        {showSettings && (
          <SoulSettingsModal
            soul={soul}
            notifyPermission={notifyPerm}
            cloudProxyReady={cloudProxyReady}
            onUpdateSoul={handleUpdateSoul}
            onRequestNotify={handleRequestNotify}
            onClearChat={handleClearChat}
            onClose={() => setShowSettings(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className={`app-shell theme-${soul.theme}`}>
      {/* In-app Notification Toast (mirrors Galaxy Watch / Android notification) */}
      {alertBanner && (
        <div className="watch-alert-toast" onClick={() => setAlertBanner(null)}>
          <img src="./assets/pochacco-avatar.png" alt="" className="toast-avatar" />
          <div className="toast-text">
            <strong>{alertBanner.title}</strong>
            <span>{alertBanner.body}</span>
          </div>
        </div>
      )}

      {/* Cozy Samsung-style Phone Home Hub Background */}
      <main className="home-hub">
        <header className="home-top-bar">
          <div className="home-couple-pill">
            <MessageCircleHeart size={15} />
            <span>
              {soul.meName} ＆ {soul.partnerName} 的專屬助理
            </span>
          </div>
          <button
            type="button"
            className="home-settings-btn"
            onClick={() => setShowSettings(true)}
          >
            <Settings size={17} />
            <span>設定</span>
          </button>
        </header>

        <section className="home-clock-block">
          <div className="home-clock">{timeStr}</div>
          <div className="home-date">{dateStr}</div>
        </section>

        {/* One-tap Install to Samsung Home Screen CTA (hidden once installed as App) */}
        {!isInstalledApp && (
          <button
            type="button"
            className="install-app-banner"
            onClick={handleInstallToHome}
          >
            <img src="./assets/icon-192.png" alt="" className="install-app-icon" />
            <div className="install-app-text">
              <strong>加到三星手機桌面（獨立 App 圖示）</strong>
              <span>
                {installPrompt
                  ? '點一下直接安裝，以後不用再開瀏覽器！'
                  : '點我看 2 秒加入手機主畫面步驟'}
              </span>
            </div>
            <span className="install-app-cta">
              <Download size={14} /> 安裝
            </span>
          </button>
        )}

        {/* Live Dual-Mode Switcher Card right on Home Screen */}
        <section className="home-card">
          <div className="home-card-title">
            <Sparkles size={15} />
            <span>雙彈出模式即時開關</span>
          </div>

          <div className="home-toggle-list">
            <div className="home-toggle-item">
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={soul.floatingBubbleEnabled}
                  onChange={(e) =>
                    handleUpdateSoul({ floatingBubbleEnabled: e.target.checked })
                  }
                />
                <span>🫧 Messenger 懸浮帕恰狗頭像</span>
              </label>
              {soul.floatingBubbleEnabled && (
                <button
                  type="button"
                  className="mini-launch-btn"
                  onClick={() => setPopupMode('bubble')}
                >
                  彈出
                </button>
              )}
            </div>

            <div className="home-toggle-item">
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={soul.bottomSheetEnabled}
                  onChange={(e) => handleUpdateSoul({ bottomSheetEnabled: e.target.checked })}
                />
                <span>⬆️ Muse 底部探頭滑出助理</span>
              </label>
              {soul.bottomSheetEnabled && (
                <button
                  type="button"
                  className="mini-launch-btn"
                  onClick={() => setPopupMode('bottom')}
                >
                  滑出
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Upcoming Reminder & Samsung Watch Quick Card */}
        <section className="home-card">
          <div className="home-card-header-row">
            <div className="home-card-title">
              <Bell size={15} />
              <span>下一則提醒（{activeReminders.length}）</span>
            </div>
            <button
              type="button"
              className="mini-watch-btn"
              onClick={handleTestWatchReminder}
            >
              <Watch size={13} /> 測手錶
            </button>
          </div>

          {activeReminders.length > 0 ? (
            <div className="home-next-reminder">
              <div className="next-rem-title">{activeReminders[0].title}</div>
              <div className="next-rem-meta">
                {formatTimeLabel(activeReminders[0].triggerAt)} · 給{' '}
                {targetLabel(activeReminders[0].target, soul)}
              </div>
            </div>
          ) : (
            <p className="home-muted">
              目前沒有提醒，點擊下方或側邊的{soul.agentName}就能用語音或文字設定！
            </p>
          )}
        </section>
      </main>

      {/* MODE 1: Muse Bottom Peeking Dock (when Bottom Mode enabled & closed) */}
      {soul.bottomSheetEnabled && popupMode !== 'bottom' && (
        <button
          type="button"
          className="muse-bottom-dock"
          onClick={() => setPopupMode('bottom')}
        >
          <div className="dock-pochacco-peek">
            <img src="./assets/pochacco-avatar.png" alt={soul.agentName} />
          </div>
          <div className="dock-label">
            <strong>呼叫 {soul.agentName}</strong>
            <span>從底部探頭對話 · 設提醒</span>
          </div>
          <ChevronUp size={18} className="dock-arrow" />
        </button>
      )}

      {/* MODE 1 OPEN: Muse Bottom Sheet Overlay */}
      {soul.bottomSheetEnabled && popupMode === 'bottom' && (
        <div className="overlay-backdrop bottom-backdrop" onClick={() => setPopupMode('none')}>
          <div className="bottom-sheet-shell" onClick={(e) => e.stopPropagation()}>
            <AgentChatPanel
              variant="bottom"
              soul={soul}
              aiConnected={aiConnected}
              activePerson={activePerson}
              mood={mood}
              messages={messages}
              reminders={reminders}
              memories={memories}
              isThinking={isThinking}
              onChangePerson={setActivePerson}
              onSendMessage={handleSendMessage}
              onConfirmAction={handleConfirmAction}
              onCancelAction={handleCancelAction}
              onAddManualReminder={handleAddManualReminder}
              onToggleReminderDone={handleToggleReminderDone}
              onDeleteReminder={handleDeleteReminder}
              onTestWatchReminder={handleTestWatchReminder}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
              onAddMemoryCategory={handleAddMemoryCategory}
              onDeleteMemoryCategory={handleDeleteMemoryCategory}
              onPokePochacco={() => setTemporaryMood('happy', 1600)}
              onOpenSettings={() => setShowSettings(true)}
              onClose={() => setPopupMode('none')}
            />
          </div>
        </div>
      )}

      {/* MODE 2: Messenger Floating Pochacco Bubble (draggable edge-snapping chat head) */}
      {soul.floatingBubbleEnabled && (
        <FloatingPochaccoBubble
          agentName={soul.agentName}
          pendingReminderCount={activeReminders.length}
          isOpen={popupMode === 'bubble'}
          isReminding={mood === 'reminding'}
          onToggle={() => setPopupMode((prev) => (prev === 'bubble' ? 'none' : 'bubble'))}
        />
      )}

      {/* MODE 2 OPEN: Messenger Floating Popover Chat Window */}
      {soul.floatingBubbleEnabled && popupMode === 'bubble' && (
        <div className="overlay-backdrop bubble-backdrop" onClick={() => setPopupMode('none')}>
          <div className="bubble-popover-shell" onClick={(e) => e.stopPropagation()}>
            <AgentChatPanel
              variant="bubble"
              soul={soul}
              aiConnected={aiConnected}
              activePerson={activePerson}
              mood={mood}
              messages={messages}
              reminders={reminders}
              memories={memories}
              isThinking={isThinking}
              onChangePerson={setActivePerson}
              onSendMessage={handleSendMessage}
              onConfirmAction={handleConfirmAction}
              onCancelAction={handleCancelAction}
              onAddManualReminder={handleAddManualReminder}
              onToggleReminderDone={handleToggleReminderDone}
              onDeleteReminder={handleDeleteReminder}
              onTestWatchReminder={handleTestWatchReminder}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
              onAddMemoryCategory={handleAddMemoryCategory}
              onDeleteMemoryCategory={handleDeleteMemoryCategory}
              onPokePochacco={() => setTemporaryMood('happy', 1600)}
              onOpenSettings={() => setShowSettings(true)}
              onClose={() => setPopupMode('none')}
            />
          </div>
        </div>
      )}

      {/* Soul Personalization & Samsung Setup Modal */}
      {showSettings && (
        <SoulSettingsModal
          soul={soul}
          notifyPermission={notifyPerm}
          cloudProxyReady={cloudProxyReady}
          onUpdateSoul={handleUpdateSoul}
          onRequestNotify={handleRequestNotify}
          onClearChat={handleClearChat}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Samsung Manual Install Help Modal (when opened in Samsung Internet / LINE / iOS) */}
      {showInstallHelp && (
        <div className="modal-backdrop" onClick={() => setShowInstallHelp(false)}>
          <div className="install-help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="settings-header">
              <div className="settings-title">
                <Download size={17} />
                <span>加到三星手機桌面（變成獨立 App）</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowInstallHelp(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="install-help-body">
              <p className="install-help-tip">
                如果目前是在 <strong>LINE 內建瀏覽器</strong> 開啟，請先點右下角「以預設瀏覽器開啟（Chrome）」喔！
              </p>
              <div className="install-help-step">
                <strong>方式 A：三星手機使用 Chrome（推薦）</strong>
                <p>點網址列右上角「<strong>⋮</strong>」→ 選擇「<strong>加到主畫面</strong>」→ 點「<strong>安裝</strong>」，桌面就會出現帕恰狗 App！</p>
              </div>
              <div className="install-help-step">
                <strong>方式 B：使用三星內建瀏覽器（Samsung Internet）</strong>
                <p>點畫面右下角「<strong>≡</strong>」選單 →「<strong>新增頁面至</strong>」→「<strong>主螢幕</strong>」！</p>
              </div>
              <button
                type="button"
                className="btn-unlock"
                style={{ width: '100%', marginTop: 6 }}
                onClick={() => setShowInstallHelp(false)}
              >
                我知道了！
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
