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
  CouplePing,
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
  personLabelForViewer,
  targetLabelForViewer,
} from './services/ai';
import {
  loadSeenPingIds,
  markPingSeen,
  pushCategoriesToCloud,
  pushMemoriesToCloud,
  pushRemindersToCloud,
  sendCouplePingToCloud,
  subscribeCoupleRoom,
} from './services/coupleSync';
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
  const [coupleSynced, setCoupleSynced] = useState(false);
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
  const activePersonRef = useRef<PersonId>(activePerson);
  const soulRef = useRef<SoulConfig>(soul);
  const localNotifiedRemIds = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem('pochacco_local_notified_rems_v1');
        return new Set(raw ? (JSON.parse(raw) as string[]) : []);
      } catch {
        return new Set();
      }
    })()
  );

  useEffect(() => {
    activePersonRef.current = activePerson;
  }, [activePerson]);

  useEffect(() => {
    soulRef.current = soul;
  }, [soul]);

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

  // Persist states & sync theme + Firebase couple config to native Android background service!
  useEffect(() => {
    saveSoul(soul);
    if (typeof window !== 'undefined' && window.PochaccoAndroid) {
      try {
        window.PochaccoAndroid.setTheme?.(soul.theme);
        window.PochaccoAndroid.syncCoupleConfig?.(
          soul.firebaseDbUrl || '',
          soul.coupleRoomCode || '',
          activePerson,
          Boolean(soul.coupleSyncEnabled),
          soul.meName || '女朋友',
          soul.partnerName || '男朋友',
          soul.agentName || '帕恰恰'
        );
      } catch {
        // ignore
      }
    }
  }, [soul, activePerson]);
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

  const isCoupleSyncConfigured = Boolean(
    soul.coupleSyncEnabled && soul.firebaseDbUrl?.trim() && soul.coupleRoomCode?.trim()
  );

  // Realtime Firebase Couple Sync subscription (receives partner's Love Pings, Shared Reminders & Memories!)
  useEffect(() => {
    if (!isCoupleSyncConfigured) {
      setCoupleSynced(false);
      return;
    }

    const unsub = subscribeCoupleRoom({
      dbUrl: soul.firebaseDbUrl,
      roomCode: soul.coupleRoomCode,
      onStatus: setCoupleSynced,
      onSnapshot: (snap) => {
        if (Array.isArray(snap.reminders)) {
          setReminders(snap.reminders);
        }
        if (Array.isArray(snap.memories)) {
          setMemories(snap.memories);
        }
        if (Array.isArray(snap.categories)) {
          setSoul((prev) => {
            const prevJson = JSON.stringify(prev.customMemoryCategories || []);
            const nextJson = JSON.stringify(snap.categories || []);
            if (prevJson === nextJson) return prev;
            return { ...prev, customMemoryCategories: snap.categories || [] };
          });
        }
        if (snap.pings && typeof snap.pings === 'object') {
          const seen = loadSeenPingIds();
          const me = activePersonRef.current;
          const curSoul = soulRef.current;
          const now = Date.now();
          const incoming = Object.values(snap.pings)
            .filter(
              (p): p is CouplePing =>
                Boolean(p && p.id && p.text) &&
                !seen.has(p.id) &&
                p.from !== me &&
                (p.to === me || p.to === 'both') &&
                now - p.createdAt < 30 * 60_000
            )
            .sort((a, b) => a.createdAt - b.createdAt);

          for (const ping of incoming) {
            markPingSeen(ping.id);
            const senderDisplay = personLabelForViewer(ping.from, me, curSoul);
            const isAck = ping.kind === 'ack';
            const title = isAck
              ? `${senderDisplay} 已收到你的訊息`
              : `${senderDisplay} 託${curSoul.agentName}對你說`;
            // When native Android background sync is active, native service already fires popup/watch alert (no duplicates!)
            const nativeHandlesAlert = Boolean(window.PochaccoAndroid?.isNativeSyncActive?.());
            if (!nativeHandlesAlert) {
              sendPochaccoNotification(title, ping.text);
              if (!window.PochaccoAndroid) {
                setAlertBanner({ title, body: ping.text });
                window.setTimeout(() => setAlertBanner(null), 3000);
              }
            }
            setTemporaryMood(isAck ? 'happy' : 'reminding', isAck ? 3500 : 5500);
            setMessages((prev) => [
              ...prev,
              {
                id: `ping-msg-${ping.id}`,
                role: 'assistant',
                text: isAck
                  ? `${senderDisplay} 已按下「我知道了」！（${ping.text}）`
                  : `${senderDisplay} 剛剛託我傳話給你：「${ping.text}」`,
                timestamp: ping.createdAt,
              },
            ]);
          }
        }
      },
    });

    return unsub;
  }, [isCoupleSyncConfigured, soul.firebaseDbUrl, soul.coupleRoomCode]);

  // Reminder polling engine (per-device local trigger so BOTH phones ring for 'both' reminders!)
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      const curPerson = activePersonRef.current;
      const curSoul = soulRef.current;
      const syncOn = Boolean(
        curSoul.coupleSyncEnabled && curSoul.firebaseDbUrl?.trim() && curSoul.coupleRoomCode?.trim()
      );

      setReminders((prev) => {
        const dueList: ReminderItem[] = [];
        for (const r of prev) {
          if (r.completed || r.triggerAt > now) continue;
          if (localNotifiedRemIds.current.has(r.id)) continue;
          // When couple sync is ON, each phone rings ONLY for reminders aimed at this phone's user or 'both'!
          const shouldRingOnThisPhone = !syncOn || r.target === curPerson || r.target === 'both';
          if (shouldRingOnThisPhone) {
            dueList.push(r);
          }
        }

        if (dueList.length > 0) {
          const nativeHandlesAlert = Boolean(
            syncOn && window.PochaccoAndroid?.isNativeSyncActive?.()
          );
          dueList.forEach((item) => {
            localNotifiedRemIds.current.add(item.id);
            const who = targetLabelForViewer(item.target, curPerson, curSoul);
            const title = `${curSoul.agentName}提醒（給 ${who}）`;
            const body = item.title;
            if (!nativeHandlesAlert) {
              sendPochaccoNotification(title, body);
              if (!window.PochaccoAndroid) {
                setAlertBanner({ title, body });
                window.setTimeout(() => setAlertBanner(null), 3000);
              }
            }
            setTemporaryMood('reminding', 5500);
          });
          try {
            localStorage.setItem(
              'pochacco_local_notified_rems_v1',
              JSON.stringify(Array.from(localNotifiedRemIds.current).slice(-120))
            );
          } catch {
            // ignore
          }
        }
        return prev;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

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

  const sendPingNow = async (to: ReminderTarget, text: string): Promise<boolean> => {
    const senderName =
      activePerson === 'me'
        ? soul.meName && soul.meName !== '我'
          ? soul.meName
          : '女朋友'
        : soul.partnerName && soul.partnerName !== '我'
        ? soul.partnerName
        : '男朋友';

    const ping: CouplePing = {
      id: `ping-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      from: activePerson,
      fromName: senderName,
      to,
      text,
      kind: 'message',
      createdAt: Date.now(),
    };
    markPingSeen(ping.id);

    if (!isCoupleSyncConfigured) {
      setAlertBanner({
        title: '💕 尚未連線兩人房間',
        body: '請先點右上角「設定」填好免費 Firebase 網址與房號喔！',
      });
      window.setTimeout(() => setAlertBanner(null), 4200);
      return false;
    }

    const sent = await sendCouplePingToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, ping);
    if (sent) {
      setAlertBanner({
        title: '傳情已送出',
        body: `「${ping.text}」已送往 ${targetLabelForViewer(ping.to, activePerson, soul)} 的手機`,
      });
      window.setTimeout(() => setAlertBanner(null), 2600);
    } else {
      setAlertBanner({
        title: '傳送失敗',
        body: '請檢查網路或到設定測試 Firebase 連線',
      });
      window.setTimeout(() => setAlertBanner(null), 3000);
    }
    setTemporaryMood('happy', 2600);
    return sent;
  };

  const handleConfirmAction = async (messageId: string) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.action || targetMsg.action.status !== 'pending') return;

    const act = targetMsg.action;

    if (act.type === 'send_ping' && act.pingDraft) {
      await sendPingNow(act.pingDraft.to, act.pingDraft.text);
    } else if (act.type === 'create_reminder' && act.reminderDraft) {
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
      setReminders((prev) => {
        const next = [newRem, ...prev];
        if (isCoupleSyncConfigured) {
          pushRemindersToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next).then(() => {
            window.PochaccoAndroid?.triggerSyncNow?.();
          });
        }
        return next;
      });
      setTemporaryMood('happy', 2600);
    } else if (act.type === 'save_memory' && act.memoryDraft) {
      const newMem: MemoryItem = {
        id: `mem-${Date.now()}`,
        category: act.memoryDraft.category,
        content: act.memoryDraft.content,
        createdBy: activePerson,
        createdAt: Date.now(),
      };
      setMemories((prev) => {
        const next = [newMem, ...prev];
        if (isCoupleSyncConfigured) {
          pushMemoriesToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next);
        }
        return next;
      });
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
    setReminders((prev) => {
      const next = [newRem, ...prev];
      if (isCoupleSyncConfigured) {
        pushRemindersToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next);
      }
      return next;
    });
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
    setReminders((prev) => {
      const next = prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r));
      if (isCoupleSyncConfigured) {
        pushRemindersToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next).then(() => {
          window.PochaccoAndroid?.triggerSyncNow?.();
        });
      }
      return next;
    });
  };

  const handleUpdateReminder = (
    id: string,
    patch: { title: string; triggerAt: number; target: ReminderTarget }
  ) => {
    const cleanTitle = patch.title.trim();
    if (!cleanTitle) return;
    setReminders((prev) => {
      const next = prev.map((r) => {
        if (r.id !== id) return r;
        const timeOrTargetChanged = r.triggerAt !== patch.triggerAt || r.target !== patch.target;
        // Rotate ID when time/target changes or re-activating so native Android AlarmClock
        // on BOTH phones always schedules and fires the updated reminder!
        const nextId =
          timeOrTargetChanged || r.completed ? `rem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` : r.id;
        if (timeOrTargetChanged || r.completed) {
          localNotifiedRemIds.current.delete(r.id);
          try {
            localStorage.setItem(
              'pochacco_local_notified_rems_v1',
              JSON.stringify(Array.from(localNotifiedRemIds.current).slice(-120))
            );
          } catch {
            // ignore
          }
        }
        return {
          ...r,
          id: nextId,
          title: cleanTitle,
          triggerAt: patch.triggerAt,
          target: patch.target,
          completed: timeOrTargetChanged ? false : r.completed,
          notified: timeOrTargetChanged ? false : r.notified,
        };
      });
      if (isCoupleSyncConfigured) {
        pushRemindersToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next).then(() => {
          window.PochaccoAndroid?.triggerSyncNow?.();
        });
      }
      return next;
    });
    setTemporaryMood('happy', 1800);
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (isCoupleSyncConfigured) {
        pushRemindersToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next).then(() => {
          window.PochaccoAndroid?.triggerSyncNow?.();
        });
      }
      return next;
    });
  };

  const handleAddMemory = (category: string, content: string) => {
    const item: MemoryItem = {
      id: `mem-${Date.now()}`,
      category,
      content,
      createdBy: activePerson,
      createdAt: Date.now(),
    };
    setMemories((prev) => {
      const next = [item, ...prev];
      if (isCoupleSyncConfigured) {
        pushMemoriesToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next);
      }
      return next;
    });
    setTemporaryMood('happy', 1800);
  };

  const handleDeleteMemory = (id: string) => {
    setMemories((prev) => {
      const next = prev.filter((m) => m.id !== id);
      if (isCoupleSyncConfigured) {
        pushMemoriesToCloud(soul.firebaseDbUrl, soul.coupleRoomCode, next);
      }
      return next;
    });
  };

  const handleAddMemoryCategory = (label: string): string => {
    const id = `cat_${Date.now()}`;
    const hasEmoji = /\p{Emoji}/u.test(label);
    const formatted = hasEmoji ? label : `🏷️ ${label}`;
    setSoul((prev) => {
      const nextCats = [
        ...(prev.customMemoryCategories || []),
        { id, label: formatted, custom: true },
      ];
      if (isCoupleSyncConfigured) {
        pushCategoriesToCloud(prev.firebaseDbUrl, prev.coupleRoomCode, nextCats);
      }
      return {
        ...prev,
        customMemoryCategories: nextCats,
      };
    });
    return id;
  };

  const handleDeleteMemoryCategory = (id: string) => {
    setSoul((prev) => {
      const nextCats = (prev.customMemoryCategories || []).filter((c) => c.id !== id);
      if (isCoupleSyncConfigured) {
        pushCategoriesToCloud(prev.firebaseDbUrl, prev.coupleRoomCode, nextCats);
      }
      return {
        ...prev,
        customMemoryCategories: nextCats,
      };
    });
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
          coupleSynced={coupleSynced}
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
          onUpdateReminder={handleUpdateReminder}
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
            activePerson={activePerson}
            coupleSynced={coupleSynced}
            notifyPermission={notifyPerm}
            cloudProxyReady={cloudProxyReady}
            onChangePerson={setActivePerson}
            onUpdateSoul={handleUpdateSoul}
            onSendTestPing={() =>
              sendPingNow(activePerson === 'me' ? 'partner' : 'me', '愛你')
            }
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
                {targetLabelForViewer(activeReminders[0].target, activePerson, soul)}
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
              coupleSynced={coupleSynced}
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
              onUpdateReminder={handleUpdateReminder}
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
              coupleSynced={coupleSynced}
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
              onUpdateReminder={handleUpdateReminder}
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
          activePerson={activePerson}
          coupleSynced={coupleSynced}
          notifyPermission={notifyPerm}
          cloudProxyReady={cloudProxyReady}
          onChangePerson={setActivePerson}
          onUpdateSoul={handleUpdateSoul}
          onSendTestPing={() =>
            sendPingNow(activePerson === 'me' ? 'partner' : 'me', '愛你')
          }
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
