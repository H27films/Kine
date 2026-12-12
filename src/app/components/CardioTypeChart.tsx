import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Page } from '../../types';
import { DoubleArrowIcon } from './DoubleArrowIcon';

type ViewMode = 'weekly' | 'monthly';

const CARDIO_TYPES = ['RUNNING', 'ROW', 'CYCLE', 'CROSS TRAINER', 'WALKING', 'TRACKER'];
const TYPE_LABELS: Record<string, string> = {
  RUNNING: 'Running',
  ROW: 'Rowing',
  CYCLE: 'Cycling',
  'CROSS TRAINER': 'Cross-Trainer',
  WALKING: 'Walking',
  TRACKER: 'Tracker',
};

const DAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getMonthBounds(offset: number) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const year = d.getFullYear();
  const month = d.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const mm = String(month + 1).padStart(2, '0');
  return {
    firstDay: `${year}-${mm}-01`,
    lastDay: `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
    label: d.toLocaleString('default', { month: 'short', year: 'numeric' }).toUpperCase(),
  };
}

interface CardioTypeChartProps {
  onNavigate?: (page: Page, data?: any) => void;
}

export const CardioTypeChart: React.FC<CardioTypeChartProps> = ({ onNavigate }) => {
  const [selectedType, setSelectedType] = useState('RUNNING');
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('weekly');
  const [refreshKey, setRefreshKey] = useState(0);

  // Listen for data updates from TrackerEditSheet etc.
  useEffect(() => {
    const handler = () => setRefreshKey(k => k + 1);
    window.addEventListener('kine:data-updated', handler);
    return () => window.removeEventListener('kine:data-updated', handler);
  }, []);

  // Weekly: navigate by actual week numbers from supabase
  const [availableWeeks, setAvailableWeeks] = useState<number[]>([]);
  const [weekIdx, setWeekIdx] = useState(0); // 0 = most recent
  const [weeklyData, setWeeklyData] = useState<number[]>(Array(7).fill(0));
  const [weeklySpeeds, setWeeklySpeeds] = useState<number[]>(Array(7).fill(0));
  const [weeklyCount, setWeeklyCount] = useState(0);
  const [monthlyCount, setMonthlyCount] = useState(0);

  // Monthly
  const [monthOffset, setMonthOffset] = useState(0);
  const [monthlyData, setMonthlyData] = useState<number[]>([]);
  const [minMonthOffset, setMinMonthOffset] = useState(0);   // most recent month with data (forward limit)
  const [maxMonthOffset, setMaxMonthOffset] = useState(24);  // oldest month with data (back limit)

  // Load min/max date and week bounds with tiny limit(1) queries (avoids PostgREST 1000-row cap & full-table transfer)
  useEffect(() => {
    const loadBounds = async () => {
      const [minDateRes, maxDateRes, minWeekRes, maxWeekRes] = await Promise.all([
        supabase
          .from('workouts')
          .select('date')
          .eq('type', 'CARDIO')
          .not('date', 'is', null)
          .order('date', { ascending: true })
          .limit(1),
        supabase
          .from('workouts')
          .select('date')
          .eq('type', 'CARDIO')
          .not('date', 'is', null)
          .order('date', { ascending: false })
          .limit(1),
        supabase
          .from('workouts')
          .select('week')
          .eq('type', 'CARDIO')
          .not('week', 'is', null)
          .order('week', { ascending: true })
          .limit(1),
        supabase
          .from('workouts')
          .select('week')
          .eq('type', 'CARDIO')
          .not('week', 'is', null)
          .order('week', { ascending: false })
          .limit(1),
      ]);

      const minDateStr = minDateRes.data?.[0]?.date as string | undefined;
      const maxDateStr = maxDateRes.data?.[0]?.date as string | undefined;
      if (minDateStr && maxDateStr) {
        const minDate = new Date(minDateStr);
        const maxDate = new Date(maxDateStr);
        const now = new Date();
        const toOffset = (d: Date) =>
          (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
        const newMin = Math.max(0, toOffset(maxDate));
        const newMax = toOffset(minDate);
        setMinMonthOffset(newMin);
        setMaxMonthOffset(newMax);
        setMonthOffset(newMin);
      }

      const minW = Number(minWeekRes.data?.[0]?.week);
      const maxW = Number(maxWeekRes.data?.[0]?.week);
      if (!isNaN(minW) && !isNaN(maxW) && maxW >= minW) {
        const weeks = Array.from({ length: maxW - minW + 1 }, (_, i) => maxW - i);
        setAvailableWeeks(weeks);
        setWeekIdx(0);
      }
    };
    loadBounds();
  }, []);

  // Load weekly bar data by week number
  useEffect(() => {
    if (viewMode !== 'weekly' || availableWeeks.length === 0) return;
    const currentWeek = availableWeeks[weekIdx];
    const load = async () => {
      const selectFields = 'day, km, week, exercises:exercise_id(exercise_name)' + (selectedType === 'RUNNING' ? ', time' : '');
      const { data } = await supabase
        .from('workouts')
        .select(selectFields)
        .eq('type', 'CARDIO')
        .eq('week', currentWeek);
      const days = Array(7).fill(0);
      const totalSecondsPerDay = Array(7).fill(0);
      let count = 0;
      if (data) {
        (data as any[]).forEach(r => {
          if ((r.exercises?.exercise_name || '').toUpperCase() !== selectedType) return;
          count++;
          const idx = DAY_ORDER.indexOf((r.day || '').toUpperCase());
          if (idx >= 0) {
            const km = Number(r.km || 0);
            days[idx] = +(days[idx] + km).toFixed(1);
            if (selectedType === 'RUNNING' && r.time) {
              const parts = String(r.time).split(':').map(Number);
              if (parts.length === 3 && parts.every(n => !isNaN(n))) {
                totalSecondsPerDay[idx] += parts[0] * 3600 + parts[1] * 60 + parts[2];
              } else if (parts.length === 2 && parts.every(n => !isNaN(n))) {
                totalSecondsPerDay[idx] += parts[0] * 60 + parts[1];
              }
            }
          }
        });
      }
      const speeds = totalSecondsPerDay.map((sec, idx) => {
        if (sec > 0 && days[idx] > 0) {
          const hours = sec / 3600;
          return +(days[idx] / hours).toFixed(1);
        }
        return 0;
      });
      setWeeklyData(days);
      setWeeklySpeeds(speeds);
      setWeeklyCount(count);
    };
    load();
  }, [selectedType, viewMode, weekIdx, availableWeeks, refreshKey]);

  // Load monthly bar data by date range
  useEffect(() => {
    if (viewMode !== 'monthly') return;
    const load = async () => {
      const { firstDay, lastDay, daysInMonth } = getMonthBounds(monthOffset);
      const { data } = await supabase
        .from('workouts')
        .select('date, km, exercises:exercise_id(exercise_name)')
        .eq('type', 'CARDIO')
        .gte('date', firstDay)
        .lte('date', lastDay);
      const byDay: Record<number, number> = {};
      let count = 0;
      if (data) {
        (data as any[]).forEach(r => {
          if ((r.exercises?.exercise_name || '').toUpperCase() !== selectedType) return;
          count++;
          const d = parseInt(r.date.split('-')[2], 10);
          byDay[d] = +((byDay[d] || 0) + Number(r.km || 0)).toFixed(1);
        });
      }
      setMonthlyData(Array.from({ length: daysInMonth }, (_, i) => byDay[i + 1] || 0));
      setMonthlyCount(count);
    };
    load();
  }, [selectedType, viewMode, monthOffset, refreshKey]);

         const displayData = viewMode === 'weekly' ? weeklyData : monthlyData;
    const rawMax = Math.max(...displayData, 0.1);
    const total = +(displayData.reduce((s, v) => s + v, 0)).toFixed(1);

    // For weekly display labels, format to one decimal place
    const displayDataForLabels = viewMode === 'weekly'
      ? weeklyData.map(v => Number(v.toFixed(1)))
      : monthlyData;

    // Monthly peak highlighting (same as 30-day chart)
    const monthlyNonZero = monthlyData.filter(v => v > 0);
    const monthlyAvg = monthlyNonZero.length > 0
      ? monthlyNonZero.reduce((a, b) => a + b, 0) / monthlyNonZero.length
      : 0;
    const monthlyMaxVal = Math.max(...monthlyData, 0);
    const monthlyPeakIdx = monthlyMaxVal > 0 ? monthlyData.findIndex(v => v === monthlyMaxVal) : -1;

    const weeklyNonZero = weeklyData.filter(v => v > 0);
    const weeklyAvg = weeklyNonZero.length > 0
      ? weeklyNonZero.reduce((a, b) => a + b, 0) / weeklyNonZero.length
      : 0;

  const currentWeekNum = availableWeeks[weekIdx] ?? '—';
  const monthBounds = getMonthBounds(monthOffset);

  const canGoBack = viewMode === 'weekly'
    ? weekIdx < availableWeeks.length - 1
    : monthOffset < maxMonthOffset;
  const canGoForward = viewMode === 'weekly'
    ? weekIdx > 0
    : monthOffset > minMonthOffset;

  const onBack = () =>
    viewMode === 'weekly' ? setWeekIdx(i => i + 1) : setMonthOffset(o => Math.min(o + 1, maxMonthOffset));
  const onForward = () =>
    viewMode === 'weekly'
      ? setWeekIdx(i => Math.max(0, i - 1))
      : setMonthOffset(o => Math.max(o - 1, minMonthOffset));

  return (
    <section className="mb-10">

      {/* WEEK / MONTH tabs + navigation + week number — above the box */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', paddingLeft: '2px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {(['weekly', 'monthly'] as ViewMode[]).map(mode => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              style={{
                fontSize: viewMode === mode ? '15px' : '10px',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '1.5px',
                color: viewMode === mode ? '#1a1a1a' : 'rgba(26,26,26,0.35)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                transition: 'all 0.15s',
                padding: 0,
                fontFamily: "'Archivo', sans-serif",
              }}
            >
              {mode === 'weekly' ? 'Week' : 'Month'}
            </button>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: '2px', marginLeft: '4px' }}>
            <button
              onClick={onBack}
              disabled={!canGoBack}
              style={{ background: 'none', border: 'none', padding: '0 8px', cursor: canGoBack ? 'pointer' : 'default', opacity: canGoBack ? 0.85 : 0.2, color: '#1a1a1a', fontSize: '24px', lineHeight: 1 }}
            >‹</button>
            <button
              onClick={onForward}
              disabled={!canGoForward}
              style={{ background: 'none', border: 'none', padding: '0 8px', cursor: canGoForward ? 'pointer' : 'default', opacity: canGoForward ? 0.85 : 0.2, color: '#1a1a1a', fontSize: '24px', lineHeight: 1 }}
            >›</button>
          </div>
        </div>
        <span style={{ fontSize: '0.95rem', fontWeight: 700, letterSpacing: '0.06em', color: '#1a1a1a', marginRight: '6px', fontFamily: "'Archivo', sans-serif" }}>
          {viewMode === 'weekly' ? currentWeekNum : monthBounds.label}
        </span>
      </div>

      {/* Chart box */}
      <div className="rounded-lg p-5" style={{ backgroundColor: 'rgba(0,0,0,0.05)', borderLeft: '2px solid rgba(0,0,0,0.9)', boxShadow: '0 5px 12px rgba(0,0,0,0.08)' }}>

        {/* Top row: type selector + count */}
        <div className="flex items-center justify-between mb-3">

          {/* Type selector — no underline, larger */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setTypePickerOpen(o => !o)}
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '1.5px',
                  color: '#1a1a1a',
                  background: 'none',
                  border: 'none',
                  borderBottom: typePickerOpen ? '2px solid transparent' : '2px solid #1a1a1a',
                  fontFamily: "'Archivo', sans-serif",
                }}
            >
              {TYPE_LABELS[selectedType]}
            </button>
            {typePickerOpen && (
              <div style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                left: 0,
                backgroundColor: '#f2f2f2',
                border: '1px solid rgba(0,0,0,0.08)',
                borderRadius: '10px',
                overflow: 'hidden',
                zIndex: 50,
                boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                minWidth: 155,
              }}>
                {CARDIO_TYPES.map(type => (
                  <div
                    key={type}
                    onClick={() => { setSelectedType(type); setTypePickerOpen(false); }}
                    style={{
                      padding: '11px 14px',
                      cursor: 'pointer',
                      fontSize: '11px',
                      fontWeight: selectedType === type ? 700 : 400,
                      color: '#1a1a1a',
                      backgroundColor: selectedType === type ? 'rgba(0,0,0,0.06)' : 'transparent',
                      letterSpacing: '0.8px',
                      textTransform: 'uppercase',
                      borderBottom: '1px solid rgba(0,0,0,0.08)',
                      fontFamily: "'Archivo', sans-serif",
                    }}
                  >
                    {TYPE_LABELS[type]}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Count circle on the right */}
          {((viewMode === 'weekly' && weeklyCount > 0) || (viewMode === 'monthly' && monthlyCount > 0)) && (
            <div style={{
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              backgroundColor: '#1a1a1a',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <span style={{ fontSize: '10px', fontWeight: 800, color: '#ffffff', lineHeight: 1, fontFamily: "'Archivo', sans-serif" }}>
                {viewMode === 'weekly' ? weeklyCount : monthlyCount}
              </span>
            </div>
          )}
        </div>

        {/* Total only + double arrow to Running+ (only for Running in week view) */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
            <span style={{ fontSize: '1.6rem', fontWeight: 900, letterSpacing: '-0.02em', color: '#1a1a1a', lineHeight: 1, fontFamily: "'Archivo', sans-serif" }}>
              {total}
            </span>
            <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,26,26,0.45)', letterSpacing: '0.12em', fontFamily: "'Archivo', sans-serif" }}>KM</span>
          </div>
          {selectedType === 'RUNNING' && viewMode === 'weekly' && onNavigate && (
            <button
              onClick={() => onNavigate('running-plus')}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              aria-label="Running+"
            >
              <DoubleArrowIcon size={16} />
            </button>
          )}
        </div>

        {/* Bar chart */}
        <div
          className="flex items-end justify-between"
          style={{ height: '176px', gap: viewMode === 'weekly' ? '12px' : '6px', position: 'relative' }}
        >
          {/* Monthly: vertical week separator lines */}
          {viewMode === 'monthly' && (() => {
            const daysCount = monthlyData.length;
            return [7, 14, 21].filter(d => d < daysCount).map(day => {
              const pct = (day / daysCount) * 100;
              return (
                <div key={day} style={{
                  position: 'absolute',
                  left: `${pct}%`,
                  top: 0,
                  bottom: 0,
                  width: '1px',
                  backgroundColor: 'rgba(0,0,0,0.08)',
                  pointerEvents: 'none',
                }} />
              );
            });
          })()}

          {/* Monthly: avg line + pill sitting on line at right end */}
          {viewMode === 'monthly' && rawMax > 0 && (() => {
            const nonZero = monthlyData.filter(v => v > 0);
            if (nonZero.length === 0) return null;
            const avg = nonZero.reduce((a, b) => a + b, 0) / nonZero.length;
            const avgPct = avg / rawMax;
            return (
               <div style={{
                 position: 'absolute',
                 left: 0,
                 right: 0,
                 bottom: `${avgPct * 100}%`,
                 height: '1px',
                 borderTop: '1px dashed rgba(0,0,0,0.35)',
                 pointerEvents: 'none',
                 zIndex: 10,
                 overflow: 'visible',
               }}>
                 <span style={{
                   position: 'absolute',
                   right: -1,
                   top: '50%',
                   transform: 'translateY(-50%)',
                   fontSize: '9px',
                   fontWeight: 800,
                   color: '#ffffff',
                   backgroundColor: '#1a1a1a',
                   borderRadius: '999px',
                   padding: '2px 6px',
                   letterSpacing: '0.3px',
                   lineHeight: 1.4,
                   whiteSpace: 'nowrap',
                   zIndex: 20,
                   fontFamily: "'Archivo', sans-serif",
                 }}>
                   {+avg.toFixed(1)}
                 </span>
               </div>
            );
          })()}

          {displayData.map((val, i) => {
            const pct = val > 0 ? Math.max(val / rawMax, 0.04) : 0;
            const isWeekly = viewMode === 'weekly';
            const isPeak = !isWeekly && i === monthlyPeakIdx && val > 0;

            // Monthly: opacity levels based on average; Weekly: opacity proportional to max
            let barColor: string;
            let barGlow: string | undefined;
            if (isWeekly) {
              const ratio = rawMax > 0 ? val / rawMax : 0;
              const minOpacity = 0.3;
              const maxOpacity = 1.0;
              const opacity = val > 0 ? minOpacity + ratio * (maxOpacity - minOpacity) : 0.07;
              barColor = `rgba(0,0,0,${opacity})`;
            } else {
              const opacity = val > 0
                ? (isPeak ? 1 : val >= monthlyAvg ? 0.65 : 0.22)
                : 0.07;
              barColor = `rgba(0,0,0,${opacity})`;
              if (isPeak) barGlow = '0 0 8px rgba(0,0,0,0.35), 0 0 16px rgba(0,0,0,0.15)';
            }

              const barLabel = val > 0 ? `${displayDataForLabels[i].toFixed(1)}` : '';
            const labelOpacity = isWeekly ? 0.7 : (isPeak ? 1 : val >= monthlyAvg ? 0.65 : 0.35);

            return (
              <div
                key={i}
                className="flex flex-col items-center h-full justify-end"
                style={{ flex: 1, minWidth: 0, maxWidth: isWeekly ? 28 : 24, position: 'relative' }}
              >
                 {/* Data label above bar — weekly: in-flow; monthly: absolute so it doesn't stretch column */}
                 {isWeekly ? (
                   <div style={{
                     fontSize: '9px',
                     fontWeight: 700,
                     color: val > 0 ? `rgba(26,26,26,${labelOpacity})` : 'transparent',
                     marginBottom: '4px',
                     lineHeight: 1,
                     whiteSpace: 'nowrap',
                     fontFamily: "'Archivo', sans-serif",
                   }}>
                     {barLabel}
                   </div>
                 ) : val > 0 ? (
                  <div style={{
                    position: 'absolute',
                    bottom: `calc(${pct * 100}% + 3px)`,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    fontSize: '9px',
                    fontWeight: isPeak ? 800 : 700,
                    color: `rgba(26,26,26,${labelOpacity})`,
                    lineHeight: 1,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                    zIndex: 5,
                    fontFamily: "'Archivo', sans-serif",
                  }}>
                    {barLabel}
                  </div>
                ) : null}
                {val > 0 && (
                  <div
                    className="w-full transition-all"
                    style={{
                      height: `${pct * 100}%`,
                      backgroundColor: barColor,
                      borderRadius: '9999px 9999px 0 0',
                      boxShadow: barGlow,
                      position: 'relative',
                    }}
                  >
                    {isWeekly && selectedType === 'RUNNING' && weeklySpeeds[i] > 0 && (
                      <div style={{
                        position: 'absolute',
                        bottom: '4px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        backgroundColor: '#f2f2f2',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '8px',
                        fontWeight: 'bold',
                        color: '#1a1a1a',
                        zIndex: 1,
                        fontFamily: "'Archivo', sans-serif",
                      }}>
                        {weeklySpeeds[i]}
                      </div>
                    )}
                  </div>
                )}

                {isWeekly && (
                  <div style={{
                    fontSize: '8px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    color: 'rgba(26,26,26,0.85)',
                    marginTop: '4px',
                    fontFamily: "'Archivo', sans-serif",
                  }}>
                    {DAY_SHORT[i]}
                  </div>
                )}
              </div>
            );
          })}
        </div>{/* end bar chart */}
      </div>
    </section>
  );
};
