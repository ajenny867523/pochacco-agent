import React, { useState } from 'react';
import { Calendar, Check, Clock, Minus, Plus, X } from 'lucide-react';

interface DateTimePickerModalProps {
  timestamp: number;
  onConfirm: (nextTs: number) => void;
  onClose: () => void;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export const DateTimePickerModal: React.FC<DateTimePickerModalProps> = ({
  timestamp,
  onConfirm,
  onClose,
}) => {
  const init = new Date(timestamp);
  const [year, setYear] = useState(init.getFullYear());
  const [month, setMonth] = useState(init.getMonth()); // 0..11
  const [day, setDay] = useState(init.getDate());
  const [hour, setHour] = useState(init.getHours());
  const [minute, setMinute] = useState(init.getMinutes());

  const setRelativeDay = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setDay(d.getDate());
  };

  const stepMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    const maxD = daysInMonth(d.getFullYear(), d.getMonth());
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setDay((prev) => Math.min(prev, maxD));
  };

  const stepDay = (delta: number) => {
    const d = new Date(year, month, day + delta);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setDay(d.getDate());
  };

  const stepHour = (delta: number) => {
    setHour((h) => (h + delta + 24) % 24);
  };

  const stepMinute = (delta: number) => {
    setMinute((m) => (m + delta + 60) % 60);
  };

  const handleSave = () => {
    const finalDate = new Date(year, month, day, hour, minute, 0, 0);
    onConfirm(finalDate.getTime());
  };

  const weekday = ['日', '一', '二', '三', '四', '五', '六'][
    new Date(year, month, day).getDay()
  ];

  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div className="picker-sheet datetime-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="picker-header">
          <span>📅 手動設定日期與時間</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉">
            <X size={16} />
          </button>
        </div>

        <div className="dt-body">
          {/* Quick day shortcuts */}
          <div className="dt-quick-row">
            <button type="button" className="dt-chip" onClick={() => setRelativeDay(0)}>
              今天
            </button>
            <button type="button" className="dt-chip" onClick={() => setRelativeDay(1)}>
              明天
            </button>
            <button type="button" className="dt-chip" onClick={() => setRelativeDay(2)}>
              後天
            </button>
            <button type="button" className="dt-chip" onClick={() => setRelativeDay(7)}>
              下週今天
            </button>
          </div>

          {/* Date Steppers */}
          <div className="dt-section-label">
            <Calendar size={14} /> 日期（{year} 年 {month + 1} 月 {day} 日 週{weekday}）
          </div>
          <div className="dt-steppers">
            <div className="dt-stepper-box">
              <span className="dt-unit">月份</span>
              <div className="dt-stepper-ctrl">
                <button type="button" onClick={() => stepMonth(-1)}>
                  <Minus size={14} />
                </button>
                <strong>{month + 1} 月</strong>
                <button type="button" onClick={() => stepMonth(1)}>
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="dt-stepper-box">
              <span className="dt-unit">日期</span>
              <div className="dt-stepper-ctrl">
                <button type="button" onClick={() => stepDay(-1)}>
                  <Minus size={14} />
                </button>
                <strong>{day} 日</strong>
                <button type="button" onClick={() => stepDay(1)}>
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Time Steppers */}
          <div className="dt-section-label">
            <Clock size={14} /> 時間（{String(hour).padStart(2, '0')}:
            {String(minute).padStart(2, '0')}）
          </div>
          <div className="dt-steppers">
            <div className="dt-stepper-box">
              <span className="dt-unit">小時</span>
              <div className="dt-stepper-ctrl">
                <button type="button" onClick={() => stepHour(-1)}>
                  <Minus size={14} />
                </button>
                <strong>{String(hour).padStart(2, '0')} 時</strong>
                <button type="button" onClick={() => stepHour(1)}>
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div className="dt-stepper-box">
              <span className="dt-unit">分鐘</span>
              <div className="dt-stepper-ctrl">
                <button type="button" onClick={() => stepMinute(-1)}>
                  <Minus size={14} />
                </button>
                <strong>{String(minute).padStart(2, '0')} 分</strong>
                <button type="button" onClick={() => stepMinute(1)}>
                  <Plus size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Quick minute & common clock shortcuts */}
          <div className="dt-quick-row">
            {[0, 15, 30, 45].map((m) => (
              <button
                key={m}
                type="button"
                className={`dt-chip ${minute === m ? 'active' : ''}`}
                onClick={() => setMinute(m)}
              >
                :{String(m).padStart(2, '0')}
              </button>
            ))}
          </div>

          <div className="dt-quick-row">
            {[
              { label: '08:00', h: 8, m: 0 },
              { label: '12:00', h: 12, m: 0 },
              { label: '18:00', h: 18, m: 0 },
              { label: '20:00', h: 20, m: 0 },
              { label: '22:00', h: 22, m: 0 },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                className={`dt-chip ${hour === t.h && minute === t.m ? 'active' : ''}`}
                onClick={() => {
                  setHour(t.h);
                  setMinute(t.m);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button type="button" className="btn-confirm dt-save-btn" onClick={handleSave}>
            <Check size={16} /> 確認時間（{month + 1}/{day} {String(hour).padStart(2, '0')}:
            {String(minute).padStart(2, '0')}）
          </button>
        </div>
      </div>
    </div>
  );
};
