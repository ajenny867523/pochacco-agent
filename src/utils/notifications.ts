export type NotifyPermission = NotificationPermission | 'unsupported';

let swReg: ServiceWorkerRegistration | null = null;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    swReg = await navigator.serviceWorker.register('./sw.js');
    return swReg;
  } catch (err) {
    console.warn('Service worker registration skipped:', err);
    return null;
  }
}

declare global {
  interface Window {
    PochaccoAndroid?: {
      closeOverlay?: () => void;
      notifyReminder?: (title: string, body: string) => void;
      openSettingsActivity?: () => void;
      isNotificationGranted?: () => boolean;
      openNotificationSettings?: () => void;
      startVoiceInput?: () => void;
      stopVoiceInput?: () => void;
      getOverlayState?: () => string;
      setOverlayOption?: (key: string, enabled: boolean) => void;
      setTheme?: (theme: string) => void;
      syncCoupleConfig?: (
        dbUrl: string,
        roomCode: string,
        person: string,
        enabled: boolean,
        meName: string,
        partnerName: string,
        agentName: string
      ) => void;
      triggerSyncNow?: () => void;
      isNativeSyncActive?: () => boolean;
    };
    __onPochaccoVoiceResult?: (text: string, isFinal: boolean) => void;
    __onPochaccoVoiceState?: (listening: boolean, errorMsg?: string) => void;
    __onPochaccoAutoSend?: (text: string) => void;
    __onPochaccoOverlayVisible?: (visible: boolean) => void;
  }
}

export function getNotificationPermission(): NotifyPermission {
  if (typeof window !== 'undefined' && window.PochaccoAndroid?.isNotificationGranted) {
    try {
      return window.PochaccoAndroid.isNotificationGranted() ? 'granted' : 'default';
    } catch {
      // fall through
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (typeof window !== 'undefined' && window.PochaccoAndroid?.openNotificationSettings) {
    try {
      window.PochaccoAndroid.openNotificationSettings();
      return window.PochaccoAndroid.isNotificationGranted?.() ? 'granted' : 'default';
    } catch {
      // fall through
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function playCuteChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880.0, 1174.66]; // D5 -> A5 -> D6 soft bell
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

export async function sendPochaccoNotification(title: string, body: string): Promise<boolean> {
  playCuteChime();

  // If running inside our native Android APK overlay, fire native Android notification (100% Galaxy Watch sync!)
  if (typeof window !== 'undefined' && window.PochaccoAndroid?.notifyReminder) {
    try {
      window.PochaccoAndroid.notifyReminder(title, body);
      return true;
    } catch {
      // fall through to web notifications
    }
  }

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([180, 90, 180]);
    } catch {
      // ignore
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & { vibrate?: number[] } = {
    body,
    icon: './assets/icon-192.png',
    badge: './assets/icon-192.png',
    tag: `pochacco-reminder-${Date.now()}`,
    vibrate: [200, 100, 200, 100, 280],
    requireInteraction: true,
  };

  try {
    const reg = swReg || (await navigator.serviceWorker?.ready);
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    // fallback below
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}
