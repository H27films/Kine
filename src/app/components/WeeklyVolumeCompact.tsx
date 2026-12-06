import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';

const WEIGHT_TYPES = ['CHEST', 'BACK', 'LEGS'];
const WEEKLY_MAX: Record<string, number> = {
  CHEST: 25000,
  BACK: 25000,
  LEGS: 30000,
};

interface WeeklyGroupData {
  group: string;
  total: number;
  count: number;
}

interface WorkoutRow {
  type: string;
  total_weight: number | null;
  exercise_id: number | null;
  exercises?: { exercise_name?: string | null } | null;
}

interface ExerciseTotal {
  name: string;
  totalWeight: number;
}

interface WeeklyVolumeCompactProps {
  selectedWeekNumber: number | null;
  allWeekNumbers: number[];
}

const WeeklyVolumeCompact: React.FC<WeeklyVolumeCompactProps> = ({ selectedWeekNumber, allWeekNumbers }) => {
  const [weeklyData, setWeeklyData] = useState<WeeklyGroupData[]>([]);
  const [weekRows, setWeekRows] = useState<WorkoutRow[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  // Default to current week (index 0 = most recent week)
  const effectiveWeek = selectedWeekNumber ?? (allWeekNumbers.length > 0 ? allWeekNumbers[0] : null);

  useEffect(() => {
    const loadWeeklyData = async () => {
      if (!effectiveWeek || allWeekNumbers.length === 0) return;
      const { data } = await supabase
        .from('workouts')
        .select('type, total_weight, exercise_id, exercises:exercise_id(exercise_name)')
        .in('type', WEIGHT_TYPES)
        .eq('week', effectiveWeek);

      const rows = (data || []) as WorkoutRow[];
      setWeekRows(rows);

      const sumByType = (list: WorkoutRow[], type: string) =>
        list.filter(r => r.type === type).reduce((s, r) => s + Number(r.total_weight || 0), 0);

      const countByType = (list: WorkoutRow[], type: string) =>
        list.filter(r => r.type === type).length;

      const groups = WEIGHT_TYPES.map(t => ({
        group: t,
        total: sumByType(rows, t),
        count: countByType(rows, t),
      }));
      setWeeklyData(groups);
    };
    loadWeeklyData();
  }, [effectiveWeek, allWeekNumbers.length]);

  const exerciseList = useMemo<ExerciseTotal[]>(() => {
    if (!selectedGroup) return [];
    const filtered = selectedGroup === 'TOTAL'
      ? weekRows
      : weekRows.filter(r => r.type === selectedGroup);

    const totalsMap = new Map<string, number>();
    for (const row of filtered) {
      const weight = Number(row.total_weight || 0);
      if (weight <= 0) continue;
      const rawName = (row.exercises?.exercise_name || 'Unknown').trim();
      totalsMap.set(rawName, (totalsMap.get(rawName) || 0) + weight);
    }

    return Array.from(totalsMap.entries())
      .map(([name, totalWeight]) => ({ name, totalWeight }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [selectedGroup, weekRows]);

  const handleGroupClick = (group: string) => {
    if (selectedGroup === group) {
      setClosing(true);
      return;
    }
    setClosing(false);
    setSelectedGroup(group);
  };

  const grandTotal = weeklyData.reduce((sum, d) => sum + d.total, 0);
  const totalCount = weeklyData.reduce((sum, d) => sum + d.count, 0);

  const renderExerciseList = (group: string) => {
    if (selectedGroup !== group) return null;
    return (
      <div
        className={closing ? 'fade-out-block' : 'fade-in-block'}
        onAnimationEnd={() => {
          if (closing) {
            setSelectedGroup(null);
            setClosing(false);
          }
        }}
        onClick={e => {
          e.stopPropagation();
          setClosing(true);
        }}
        style={{
          borderTop: '1px solid rgba(0,0,0,0.75)',
          padding: '14px 0 6px',
          marginTop: '12px',
          willChange: 'opacity, transform',
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ marginBottom: '10px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1a1a1a', letterSpacing: '0.04em', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>
                {group}
              </span>
              {exerciseList.length > 0 && (
                <span style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,26,26,0.45)', letterSpacing: '0.08em', fontFamily: "'Archivo', sans-serif" }}>
                  {exerciseList.length} EX
                </span>
              )}
            </div>
            {effectiveWeek && (
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'rgba(26,26,26,0.5)', letterSpacing: '0.06em', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>
                WEEK {effectiveWeek}
              </span>
            )}
          </div>
          {exerciseList.length === 0 ? (
            <div style={{ fontSize: '12px', fontWeight: 400, color: 'rgba(26,26,26,0.45)', fontFamily: "'Archivo', sans-serif", padding: '2px 0' }}>
              No exercises logged this week
            </div>
          ) : (
            exerciseList.map((entry) => (
              <div
                key={entry.name}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 0' }}
              >
                <span style={{ fontSize: '12px', fontWeight: 500, color: '#1a1a1a', fontFamily: "'Archivo', sans-serif", letterSpacing: '0.02em' }}>
                  {entry.name.charAt(0).toUpperCase() + entry.name.slice(1).toLowerCase()}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ fontSize: '13px', fontWeight: 550, color: '#1a1a1a', fontFamily: "'Archivo', sans-serif" }}>
                    {Math.round(entry.totalWeight).toLocaleString()}
                  </span>
                  <span style={{ fontSize: '8px', fontWeight: 500, color: 'rgba(26,26,26,0.4)', letterSpacing: '0.04em', fontFamily: "'Archivo', sans-serif" }}>
                    KG
                  </span>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontFamily: "'Archivo', sans-serif" }}>
      {/* BREAKDOWN header matching WEEKLY style */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '4px' }}>
        <span style={{
          fontSize: '1.1rem', fontWeight: 700, letterSpacing: '0.15em',
          textTransform: 'uppercase', color: '#1a1a1a', fontFamily: "'Archivo', sans-serif",
        }}>Breakdown</span>
      </div>
      {weeklyData.map(({ group, total, count }) => {
        const maxVal = WEEKLY_MAX[group] ?? 30000;
        const pct = maxVal > 0 ? Math.min((total / maxVal) * 100, 100) : 0;
        const isSelected = selectedGroup === group;
        const isDimmed = selectedGroup !== null && !isSelected;
        return (
          <div key={group}>
            <div
              onClick={() => handleGroupClick(group)}
              style={{
                cursor: 'pointer',
                opacity: isDimmed ? 0.45 : 1,
                transition: 'opacity 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ color: '#1a1a1a', fontWeight: isSelected ? 800 : 650, fontSize: '12px', letterSpacing: '1px', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>{group}</span>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '3px' }}>
                  <span style={{ color: '#1a1a1a', fontWeight: 900, fontSize: '14px', letterSpacing: '-0.02em', lineHeight: 1, fontFamily: "'Archivo', sans-serif" }}>
                    {Math.round(total).toLocaleString()}
                  </span>
                  <span style={{ color: 'rgba(26,26,26,0.45)', fontWeight: 700, fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>kg</span>
                </div>
              </div>
              <div style={{ height: '30px', width: '100%', backgroundColor: 'rgba(26,26,26,0.1)', borderRadius: '999px', overflow: 'hidden', padding: '4px', position: 'relative' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${pct}%`,
                    background: '#1a1a1a',
                    borderRadius: '999px',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                    transition: 'width 0.5s cubic-bezier(0.4,0,0.2,1)',
                  }}
                />
                {count > 0 && (
                  <div style={{
                    position: 'absolute',
                    bottom: '6px',
                    left: '6px',
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    backgroundColor: '#1a1a1a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#ffffff',
                    lineHeight: 1,
                    fontFamily: "'Archivo', sans-serif",
                  }}>
                    {count}
                  </div>
                )}
              </div>
            </div>
            {renderExerciseList(group)}
          </div>
        );
      })}
      {/* TOTAL bar */}
      <div>
        <div
          onClick={() => handleGroupClick('TOTAL')}
          style={{
            cursor: 'pointer',
            opacity: selectedGroup !== null && selectedGroup !== 'TOTAL' ? 0.45 : 1,
            transition: 'opacity 0.2s ease',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ color: '#1a1a1a', fontWeight: selectedGroup === 'TOTAL' ? 800 : 650, fontSize: '12px', letterSpacing: '1px', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>Total</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '3px' }}>
              <span style={{ color: '#1a1a1a', fontWeight: 900, fontSize: '14px', letterSpacing: '-0.02em', lineHeight: 1, fontFamily: "'Archivo', sans-serif" }}>
                {Math.round(grandTotal).toLocaleString()}
              </span>
              <span style={{ color: 'rgba(26,26,26,0.45)', fontWeight: 700, fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase', fontFamily: "'Archivo', sans-serif" }}>kg</span>
            </div>
          </div>
          <div style={{ height: '30px', width: '100%', backgroundColor: 'rgba(26,26,26,0.1)', borderRadius: '999px', overflow: 'hidden', padding: '4px', position: 'relative' }}>
            <div
              style={{
                height: '100%',
                width: `${Math.min((grandTotal / 80000) * 100, 100)}%`,
                background: '#1a1a1a',
                borderRadius: '999px',
                boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                transition: 'width 0.5s cubic-bezier(0.4,0,0.2,1)',
              }}
            />
            {totalCount > 0 && (
              <div style={{
                position: 'absolute',
                bottom: '6px',
                left: '6px',
                width: '18px',
                height: '18px',
                borderRadius: '50%',
                backgroundColor: '#1a1a1a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                fontWeight: 700,
                color: '#ffffff',
                lineHeight: 1,
                fontFamily: "'Archivo', sans-serif",
              }}>
                {totalCount}
              </div>
            )}
          </div>
        </div>
        {renderExerciseList('TOTAL')}
      </div>
    </div>
  );
};

export default WeeklyVolumeCompact;