import React, { useState } from 'react';
import {
  Bell,
  HeartHandshake,
  KeyRound,
  Lock,
  Palette,
  Sliders,
  Smartphone,
  Sparkles,
  Watch,
  X,
} from 'lucide-react';
import { PersonId, PochaccoTone, SoulConfig, ThemePreset } from '../types';
import { NotifyPermission } from '../utils/notifications';
import {
  AvailableModelInfo,
  fetchAvailableGeminiModels,
  getEnvGeminiKey,
  testGeminiConnection,
} from '../services/ai';
import { testFirebaseConnection } from '../services/coupleSync';
import { CustomSelect } from './CustomSelect';

interface SoulSettingsModalProps {
  soul: SoulConfig;
  activePerson: PersonId;
  coupleSynced: boolean;
  notifyPermission: NotifyPermission;
  cloudProxyReady: boolean;
  onChangePerson: (p: PersonId) => void;
  onUpdateSoul: (patch: Partial<SoulConfig>) => void;
  onSendTestPing: () => Promise<boolean>;
  onRequestNotify: () => void;
  onClearChat: () => void;
  onClose: () => void;
}

const THEMES: { id: ThemePreset; name: string; color: string }[] = [
  { id: 'coral', name: '經典珊瑚紅', color: '#e46b64' },
  { id: 'cream', name: '奶油拿鐵', color: '#c98a5b' },
  { id: 'sakura', name: '櫻花軟粉', color: '#e47ea4' },
  { id: 'sky', name: '晴空軟藍', color: '#5d9be0' },
];

export const SoulSettingsModal: React.FC<SoulSettingsModalProps> = ({
  soul,
  activePerson,
  coupleSynced,
  notifyPermission,
  cloudProxyReady,
  onChangePerson,
  onUpdateSoul,
  onSendTestPing,
  onRequestNotify,
  onClearChat,
  onClose,
}) => {
  const [showKeyGuide, setShowKeyGuide] = useState(false);
  const [showFirebaseGuide, setShowFirebaseGuide] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingFb, setTestingFb] = useState(false);
  const [fbResult, setFbResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [sendingPing, setSendingPing] = useState(false);

  const handleTestPingClick = async () => {
    setSendingPing(true);
    const ok = await onSendTestPing();
    setSendingPing(false);
    setFbResult(
      ok
        ? {
            ok: true,
            message: `已傳送測試愛心給「${activePerson === 'me' ? '🧑 男生手機' : '👩 女生手機'}」！請確認對方手機設定已選另一邊的身分喔 💕`,
          }
        : { ok: false, message: '傳送失敗，請先點「測試並連線」確認 Firebase 狀態' }
    );
  };
  const [availableModels, setAvailableModels] = useState<AvailableModelInfo[]>([
    { id: 'gemini-3.5-flash-lite', displayName: 'gemini-3.5-flash-lite（官方免費推薦）' },
  ]);
  const [loadingModels, setLoadingModels] = useState(false);
  const hasEnvKey = Boolean(getEnvGeminiKey());

  const handleTestFirebase = async () => {
    setTestingFb(true);
    setFbResult(null);
    const res = await testFirebaseConnection(soul.firebaseDbUrl, soul.coupleRoomCode);
    setFbResult(res);
    setTestingFb(false);
    if (res.ok && !soul.coupleSyncEnabled) {
      onUpdateSoul({ coupleSyncEnabled: true });
    }
  };

  const handleLoadModels = async () => {
    setLoadingModels(true);
    const res = await fetchAvailableGeminiModels(soul);
    setLoadingModels(false);
    if (res.ok && res.models.length > 0) {
      setAvailableModels(res.models);
      setTestResult({ ok: true, message: `已載入 ${res.models.length} 個你的帳號可用模型！` });
    } else {
      setTestResult({ ok: false, message: res.error || '無法讀取模型列表' });
    }
  };

  const isNativeAndroid = Boolean(
    typeof window !== 'undefined' && window.PochaccoAndroid?.getOverlayState
  );
  const [nativeState, setNativeState] = useState<{
    bubble: boolean;
    bottom: boolean;
    wakeWord: boolean;
  }>(() => {
    if (typeof window !== 'undefined' && window.PochaccoAndroid?.getOverlayState) {
      try {
        return JSON.parse(window.PochaccoAndroid.getOverlayState());
      } catch {
        // ignore
      }
    }
    return { bubble: true, bottom: false, wakeWord: false };
  });

  const handleNativeToggle = (key: 'bubble' | 'bottom' | 'wakeWord', checked: boolean) => {
    setNativeState((prev) => ({ ...prev, [key]: checked }));
    window.PochaccoAndroid?.setOverlayOption?.(key, checked);
  };

  const handleTestKey = async () => {
    setTestingKey(true);
    setTestResult(null);
    const res = await testGeminiConnection(soul, cloudProxyReady);
    setTestResult(res);
    setTestingKey(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div className="settings-title">
            <Sparkles size={18} />
            <span>帕恰狗 Soul 與雙模式設定</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="settings-scroll">
          {/* 1. Dual Popup Mode Toggles (syncs directly with Android native overlay when inside APK!) */}
          <section className="settings-section">
            <h3>
              <Sliders size={15} /> 彈出方式開關（可同時開啟或自由切換）
            </h3>
            {isNativeAndroid ? (
              <>
                <label className="toggle-row">
                  <div>
                    <strong>🫧 桌布漂浮去背帕恰恰頭像</strong>
                    <p>飄在手機桌布與任何 App 旁，可自由拖曳、一秒點開對話</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={nativeState.bubble}
                    onChange={(e) => handleNativeToggle('bubble', e.target.checked)}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <strong>⬆️ 常駐螢幕最底部小拉把</strong>
                    <p>預設關閉不擋打字；需要時再開</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={nativeState.bottom}
                    onChange={(e) => handleNativeToggle('bottom', e.target.checked)}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <strong>喊「帕恰恰」持續語音喚醒（預設關閉）</strong>
                    <p>會持續收音較耗電且可能暫停音樂，建議改用「長按開機鍵（側鍵）」呼叫 Muse 底部說話條</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={nativeState.wakeWord}
                    onChange={(e) => handleNativeToggle('wakeWord', e.target.checked)}
                  />
                </label>
              </>
            ) : (
              <>
                <label className="toggle-row">
                  <div>
                    <strong>🫧 Messenger 懸浮帕恰狗頭像</strong>
                    <p>帕恰狗小圓球飄在螢幕旁邊，可自由拖曳、一秒點開對話</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={soul.floatingBubbleEnabled}
                    onChange={(e) => onUpdateSoul({ floatingBubbleEnabled: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <strong>⬆️ Muse 底部探頭滑出助理</strong>
                    <p>帕恰狗停駐在畫面底部邊緣，點一下就從螢幕下方探頭滑出</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={soul.bottomSheetEnabled}
                    onChange={(e) => onUpdateSoul({ bottomSheetEnabled: e.target.checked })}
                  />
                </label>
              </>
            )}
          </section>

          {/* 2. Couple Realtime Cloud Sync (Free Firebase Realtime Database!) */}
          <section className="settings-section">
            <h3>
              <HeartHandshake size={15} /> 兩人即時雲端互動（隔空傳愛你＋雙手機同步提醒）
            </h3>
            {coupleSynced && (
              <div className="env-active-badge">
                💕 已連線兩人房間「{soul.coupleRoomCode}」！傳愛你與提醒即時互通中
              </div>
            )}
            <label className="toggle-row">
              <div>
                <strong>💕 開啟兩人雲端即時同步（免費 Firebase）</strong>
                <p>兩支手機填一樣的網址與房號，就能互傳愛心大帕恰恰＆同步提醒記憶庫</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(soul.coupleSyncEnabled)}
                onChange={(e) => onUpdateSoul({ coupleSyncEnabled: e.target.checked })}
              />
            </label>

            <div className="field-custom-wrap">
              <span>這支手機是誰的？（兩支手機請務必各選不同邊！）</span>
              <CustomSelect
                title="選擇這支手機的身分"
                value={activePerson}
                options={[
                  { value: 'me', label: `👩 女生手機（顯示 👩 我，對方看到「${soul.meName || '女朋友'}」）` },
                  { value: 'partner', label: `🧑 男生手機（顯示 🧑 我，對方看到「${soul.partnerName || '男朋友'}」）` },
                ]}
                onChange={(v) => onChangePerson(v as PersonId)}
              />
            </div>

            <label className="field-full">
              <span>Firebase Realtime Database 網址</span>
              <input
                type="url"
                value={soul.firebaseDbUrl || ''}
                onChange={(e) => {
                  setFbResult(null);
                  onUpdateSoul({ firebaseDbUrl: e.target.value });
                }}
                placeholder="https://你的專案-default-rtdb.asia-southeast1.firebasedatabase.app"
              />
            </label>

            <label className="field-full">
              <span>兩人專屬私密房號（只有你們兩人知道的英文＋數字）</span>
              <div className="key-input-row">
                <input
                  type="text"
                  value={soul.coupleRoomCode || ''}
                  onChange={(e) => {
                    setFbResult(null);
                    onUpdateSoul({ coupleRoomCode: e.target.value });
                  }}
                  placeholder="例：pochacco-0520"
                />
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={handleTestFirebase}
                  disabled={testingFb}
                >
                  {testingFb ? '測試中...' : '測試並連線'}
                </button>
              </div>
            </label>

            {fbResult && (
              <div className={`key-test-msg ${fbResult.ok ? 'is-ok' : 'is-err'}`}>
                {fbResult.ok ? '✅ ' : '⚠️ '}
                {fbResult.message}
              </div>
            )}

            {soul.coupleSyncEnabled && soul.firebaseDbUrl && soul.coupleRoomCode && (
              <button
                type="button"
                className="btn-secondary-sm"
                style={{ justifyContent: 'center', padding: '10px 12px' }}
                onClick={handleTestPingClick}
                disabled={sendingPing}
              >
                {sendingPing
                  ? '傳送中...'
                  : `💌 立刻傳一顆「愛你」測試給 ${activePerson === 'me' ? '🧑 男生手機' : '👩 女生手機'}`}
              </button>
            )}

            <button
              type="button"
              className="link-btn"
              onClick={() => setShowFirebaseGuide((v) => !v)}
            >
              {showFirebaseGuide ? '收合 Firebase 開通教學' : '如何 2 分鐘免費取得 Firebase 網址？'}
            </button>
            {showFirebaseGuide && (
              <div className="guide-box">
                1. 用 Google 帳號打開 <strong>console.firebase.google.com</strong> → 建立專案（免開分析）<br />
                2. 左側選單點「<strong>建置 → Realtime Database → 建立資料庫</strong>」→ 選新加坡 → 選「<strong>以測試模式啟動</strong>」<br />
                3. 複製上方那串 <strong>https://...firebasedatabase.app</strong> 網址，貼進兩支手機並填同一個私密房號即可！
              </div>
            )}
          </section>

          {/* 3. Soul Personalization */}
          <section className="settings-section">
            <h3>
              <Palette size={15} /> Soul 個人化設計
            </h3>
            <div className="field-grid">
              <label>
                <span>帕恰狗的名字</span>
                <input
                  type="text"
                  value={soul.agentName}
                  onChange={(e) => onUpdateSoul({ agentName: e.target.value })}
                />
              </label>
              <label>
                <span>口頭禪</span>
                <input
                  type="text"
                  value={soul.catchphrase}
                  onChange={(e) => onUpdateSoul({ catchphrase: e.target.value })}
                />
              </label>
            </div>

            <div className="field-grid">
              <label>
                <span>👩 女生稱呼（男生手機看到）</span>
                <input
                  type="text"
                  value={soul.meName}
                  onChange={(e) => onUpdateSoul({ meName: e.target.value })}
                  placeholder="女朋友"
                />
              </label>
              <label>
                <span>🧑 男生稱呼（女生手機看到）</span>
                <input
                  type="text"
                  value={soul.partnerName}
                  onChange={(e) => onUpdateSoul({ partnerName: e.target.value })}
                  placeholder="男朋友"
                />
              </label>
            </div>

            <div className="field-grid">
              <div className="field-custom-wrap">
                <span>說話語氣</span>
                <CustomSelect
                  title="選擇說話語氣"
                  value={soul.tone}
                  options={[
                    { value: 'playful', label: '🐶 活潑撒嬌狗狗風' },
                    { value: 'gentle', label: '💛 溫柔體貼陪伴風' },
                    { value: 'concise', label: '⚡ 俐落簡短秘書風' },
                  ]}
                  onChange={(v) => onUpdateSoul({ tone: v as PochaccoTone })}
                />
              </div>
              <div className="field-custom-wrap">
                <span>待機預設姿勢</span>
                <CustomSelect
                  title="選擇待機姿勢"
                  value={soul.defaultPose}
                  options={[
                    { value: 'sit', label: '🐾 坐姿（帕恰狗.glb）' },
                    { value: 'stand', label: '🦴 站姿（帕恰狗_站立.glb）' },
                  ]}
                  onChange={(v) => onUpdateSoul({ defaultPose: v as 'sit' | 'stand' })}
                />
              </div>
            </div>

            <div className="theme-picker">
              <span>主題配色</span>
              <div className="theme-dots">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`theme-chip ${soul.theme === t.id ? 'active' : ''}`}
                    onClick={() => onUpdateSoul({ theme: t.id })}
                  >
                    <span className="swatch" style={{ background: t.color }} />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 3. Gemini AI Brain & Token Monitor */}
          <section className="settings-section">
            <h3>
              <KeyRound size={15} /> Gemini AI 大腦設定
            </h3>
            {(cloudProxyReady || hasEnvKey) && !soul.geminiApiKey && (
              <div className="env-active-badge">
                ✅ {cloudProxyReady ? '已透過雲端安全環境變數接通 Gemini（免重複貼 Key）' : '已偵測到本機 .env.local 金鑰'}
              </div>
            )}
            <label className="field-full">
              <span>Gemini API Key（僅儲存在本機，不會上傳給第三方）</span>
              <div className="key-input-row">
                <input
                  type="password"
                  value={soul.geminiApiKey}
                  onChange={(e) => {
                    setTestResult(null);
                    onUpdateSoul({ geminiApiKey: e.target.value });
                  }}
                  placeholder={cloudProxyReady || hasEnvKey ? '（已由環境變數啟用，可留空）' : '貼上 AIza... 立即啟用完整 AI 問答'}
                />
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={handleTestKey}
                  disabled={testingKey}
                >
                  {testingKey ? '測試中...' : '測試連線'}
                </button>
              </div>
            </label>
            {testResult && (
              <div className={`key-test-msg ${testResult.ok ? 'is-ok' : 'is-err'}`}>
                {testResult.ok ? '✅ ' : '⚠️ '}
                {testResult.message}
              </div>
            )}
            <div className="field-grid">
              <div className="field-custom-wrap">
                <span>模型（點下方載入進階模型）</span>
                <CustomSelect
                  title="選擇 Gemini 模型"
                  value={soul.geminiModel}
                  options={[
                    ...(!availableModels.some((m) => m.id === soul.geminiModel)
                      ? [{ value: soul.geminiModel, label: soul.geminiModel }]
                      : []),
                    ...availableModels.map((m) => ({ value: m.id, label: m.displayName })),
                  ]}
                  onChange={(v) => onUpdateSoul({ geminiModel: v })}
                />
              </div>
              <div className="token-box">
                <span>累計預估 Token</span>
                <strong>{soul.estimatedTokensUsed.toLocaleString()}</strong>
              </div>
            </div>

            <button
              type="button"
              className="link-btn"
              onClick={handleLoadModels}
              disabled={loadingModels}
            >
              {loadingModels ? '讀取中...' : '🔄 讀取此 API Key 可用的所有模型（換更強模型）'}
            </button>

            <label className="toggle-row">
              <div>
                <strong>🌐 開啟免費即時連網（天氣＆維基百科）</strong>
                <p>免綁信用卡！問台灣天氣、氣溫降雨或查百科知識都會即時聯網抓最新資料</p>
              </div>
              <input
                type="checkbox"
                checked={soul.enableWebSearch !== false}
                onChange={(e) => onUpdateSoul({ enableWebSearch: e.target.checked })}
              />
            </label>

            <button
              type="button"
              className="link-btn"
              onClick={() => setShowKeyGuide((v) => !v)}
            >
              {showKeyGuide ? '收合申請教學' : '如何 1 分鐘免費取得 Gemini API Key？'}
            </button>
            {showKeyGuide && (
              <div className="guide-box">
                1. 用 Google 帳號打開 <strong>aistudio.google.com/apikey</strong>
                <br />
                2. 點擊「Create API key」即可取得免費額度的 Key
                <br />
                3. 貼到上方欄位，帕恰狗立刻從體驗模式升級為真 AI（兩人日常聊天幾乎都在免費額度內！）
              </div>
            )}
          </section>

          {/* 4. Private Lock & Notifications */}
          <section className="settings-section">
            <h3>
              <Lock size={15} /> 兩人私密空間與通知權限
            </h3>
            <label className="toggle-row">
              <div>
                <strong>🔒 開啟 4 碼私人密碼鎖</strong>
                <p>只有知道密碼的妳跟男朋友能打開帕恰狗</p>
              </div>
              <input
                type="checkbox"
                checked={soul.pinEnabled}
                onChange={(e) => onUpdateSoul({ pinEnabled: e.target.checked })}
              />
            </label>
            {soul.pinEnabled && (
              <label className="field-full">
                <span>4 碼密碼（預設 0520）</span>
                <input
                  type="text"
                  maxLength={4}
                  value={soul.pinCode}
                  onChange={(e) =>
                    onUpdateSoul({ pinCode: e.target.value.replace(/\D/g, '').slice(0, 4) })
                  }
                />
              </label>
            )}

            <div className="notify-status-row">
              <div>
                <Bell size={15} />
                <span>
                  手機通知權限：
                  <strong>
                    {notifyPermission === 'granted'
                      ? '已開啟（可同步手錶）'
                      : notifyPermission === 'denied'
                      ? '已封鎖（請至瀏覽器網站設定開啟）'
                      : '尚未開啟'}
                  </strong>
                </span>
              </div>
              {notifyPermission !== 'granted' && (
                <button type="button" className="btn-primary-sm" onClick={onRequestNotify}>
                  開啟權限
                </button>
              )}
            </div>
          </section>

          {/* 5. Samsung Phone + Galaxy Watch Guide */}
          <section className="settings-section samsung-guide">
            <h3>
              <Smartphone size={15} /> <Watch size={15} /> 三星手機＋Galaxy Watch 搭配指南
            </h3>
            <ol>
              <li>
                <strong>安裝到桌面：</strong>在三星手機用 Chrome 打開本頁 → 右上角選單點「<strong>加到主畫面 / 安裝應用程式</strong>」。
              </li>
              <li>
                <strong>手錶同步震動：</strong>打開手機上的 <strong>Galaxy Wearable</strong> App → 手錶設定 → 通知 → 應用程式通知 → 把 <strong>Chrome / 帕恰恰 AI</strong> 打開，提醒就會自動同步到手錶！
              </li>
              <li>
                <strong>三星內建浮動小圓球密技：</strong>在「最近使用的應用程式」長按帕恰恰 AI 圖示 → 選「<strong>以彈出視窗檢視</strong>」→ 點上方橫條縮成圓球，在升級第二階段 APK 前就能跨 App 懸浮使用！
              </li>
            </ol>
          </section>

          <div className="settings-footer-actions">
            <button type="button" className="btn-danger-ghost" onClick={onClearChat}>
              清空聊天紀錄
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
