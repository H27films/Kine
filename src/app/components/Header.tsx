import React, { useState, useRef, useEffect } from 'react';
import { Menu, ArrowLeft, BarChart3, Mic } from 'lucide-react';
import { Page } from '../../types';
import { RunningManIcon as NewRunningManIcon, CaloriesIcon as NewCaloriesIcon, ProfileIcon as NewProfileIcon } from './NavIcons';
import { supabase } from '../../lib/supabase';
import { QuickLogVoice } from './QuickLogVoice';

interface HeaderProps {
  title: string;
  currentPage?: Page;
  onBack?: () => void;
  onNavigate?: (page: Page) => void;
  onToggleWeeklySummary?: () => void;
  showWeeklySummary?: boolean;
  onToggleQuickLog?: () => void;
  showQuickLog?: boolean;
  showQuickLogVoice?: boolean;
  trackerMultiplier?: number;
  onToggleQuickLogVoice?: () => void;
}

const headerTextStyle: React.CSSProperties = {
  fontFamily: "'Archivo', sans-serif",
  fontSize: '20px',
  fontWeight: 530,
  fontStretch: '200%',
  letterSpacing: '0.8em',
  lineHeight: '1',
  color: '#1a1a1a',
  textTransform: 'uppercase',
};

const secondaryHeaderTextStyle: React.CSSProperties = {
  ...headerTextStyle,
  fontSize: '12px',
};

const DumbbellIcon = ({ size = 16 }: { size?: number }) => (
  <img src="/icons/dumbbell.svg" style={{ width: size, height: size }} alt="weights" />
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type IconComponent = React.ComponentType<any>;

export const Header: React.FC<HeaderProps> = ({ title, currentPage, onBack, onNavigate, onToggleWeeklySummary, onToggleQuickLog, showQuickLogVoice, trackerMultiplier, onToggleQuickLogVoice }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [score, setScore] = useState<number>(0);
  const menuButtonRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const isDashboard = !title;

  // Fetch today's score on dashboard page
  useEffect(() => {
    if (!isDashboard) return;
    const load = async () => {
      const today = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        timeZone: 'Asia/Kuala_Lumpur',
      }).format(new Date());
      const { data } = await supabase
        .from('workouts')
        .select('total_score')
        .eq('date', today)
        .not('total_score', 'is', null)
        .limit(1);
      setScore(data && data.length > 0 ? Number(data[0].total_score) : 0);
    };
    load();
  }, [isDashboard]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inButton = menuButtonRef.current?.contains(target);
      const inDropdown = dropdownRef.current?.contains(target);
      if (!inButton && !inDropdown) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const menuItems: { label: string; icon: IconComponent; page: Page }[] = [
    { label: 'Weights',  icon: DumbbellIcon,                                                                   page: 'weights'      },
    { label: 'Cardio',   icon: ({ size }: { size?: number }) => <NewRunningManIcon size={size} color="#1a1a1a" />, page: 'cardio'    },
    { label: 'Calories', icon: ({ size }: { size?: number }) => <NewCaloriesIcon size={size} color="#1a1a1a" />,  page: 'calories'  },
    { label: 'Analytics+',    icon: ({ size }: { size?: number }) => <BarChart3 size={size} color="#1a1a1a" />,        page: 'analytics' },
    { label: 'Weights+', icon: DumbbellIcon,                                                                   page: 'weights-plus' },
    { label: 'Run+',     icon: ({ size }: { size?: number }) => <NewRunningManIcon size={size} color="#1a1a1a" />, page: 'running-plus' },
  ];

  const getLogIcon = () => {
    if (currentPage === 'weights') return <img src="/icons/dumbbell.svg" style={{ width: 20, height: 20 }} alt="weights" />;
    if (currentPage === 'cardio') return <NewRunningManIcon size={24} color="#1a1a1a" />;
    if (currentPage === 'calories') return <NewCaloriesIcon size={25} color="#1a1a1a" />;
    if (currentPage === 'profile') return <NewProfileIcon size={22} color="#1a1a1a" />;
    return null;
  };

  const isLogPage = currentPage === 'weights' || currentPage === 'cardio' || currentPage === 'calories' || currentPage === 'profile';
  const logIcon = getLogIcon();

  return (
    <>
      <header
        className="fixed top-0 left-0 right-0 z-50 flex justify-between items-center px-5"
        style={{
          backgroundColor: 'rgba(242,242,242,0.85)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          paddingTop: 'env(safe-area-inset-top)',
          height: 'calc(4rem + env(safe-area-inset-top))',
          paddingBottom: '0',
          boxShadow: '0 1px 1px rgba(0,0,0,0.01)',
          borderBottom: '1px solid rgba(0,0,0,0.01)',
        }}
      >
        <div className="relative flex items-center w-12" ref={menuButtonRef}>
          {onBack ? (
            <button onClick={onBack} className="hover:opacity-80 transition-opacity min-h-[44px] min-w-[44px] -ml-3 flex items-center justify-center">
              <ArrowLeft size={22} color="#1a1a1a" />
            </button>
          ) : (
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              aria-expanded={menuOpen}
              aria-label="Open navigation menu"
              className="hover:opacity-80 transition-opacity min-h-[44px] min-w-[44px] -ml-3 flex items-center justify-center"
            >
              <Menu size={18} color="#1a1a1a" />
            </button>
          )}
        </div>

        {isDashboard ? (
          <>
            <div className="flex items-center justify-center flex-1">
              <button
                onClick={onToggleWeeklySummary}
                style={{ background: 'none', border: 'none', cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }}
              >
                <span style={headerTextStyle}>
                  KINÉ
                </span>
              </button>
            </div>
            <div className="flex items-center justify-end" style={{ width: 48 }}>
              <button
                onClick={onToggleQuickLog}
                onMouseDown={(e) => e.stopPropagation()}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, WebkitTapHighlightColor: 'transparent', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <div style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  backgroundColor: '#1a1a1a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: '#f2f2f2', lineHeight: 1, fontFamily: "'Archivo', sans-serif" }}>
                    {score > 0 ? score : '-'}
                  </span>
                </div>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-center flex-1">
              {isLogPage && logIcon ? (
                logIcon
              ) : (
                <span className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: '#1a1a1a' }}>{title}</span>
              )}
            </div>
            <div className="flex items-center justify-end w-12">
              <button
                onClick={onToggleWeeklySummary}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, WebkitTapHighlightColor: 'transparent' }}
              >
                <span style={secondaryHeaderTextStyle}>
                  KINÉ
                </span>
              </button>
            </div>
          </>
        )}
      </header>
      {menuOpen && (
        <div
          ref={dropdownRef}
          role="menu"
          style={{
            position: 'fixed',
            top: 'calc(4rem + env(safe-area-inset-top) + 8px)',
            left: '16px',
            width: '204px',
            zIndex: 60,
            padding: '6px',
            borderRadius: '16px',
            background: 'linear-gradient(145deg, rgba(255, 255, 255, 0.72) 0%, rgba(242, 242, 242, 0.56) 100%)',
            backdropFilter: 'blur(24px) saturate(160%)',
            WebkitBackdropFilter: 'blur(24px) saturate(160%)',
            border: '1px solid rgba(255, 255, 255, 0.78)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.9), inset 0 -1px 0 rgba(0, 0, 0, 0.04), 0 16px 36px rgba(0, 0, 0, 0.10), 0 2px 8px rgba(0, 0, 0, 0.05)',
            fontFamily: "'Archivo', sans-serif",
            animation: 'fadeIn 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <button
            role="menuitem"
            onClick={() => {
              onToggleQuickLogVoice?.();
              setMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-3 text-left transition-all duration-150 hover:bg-white/60 active:scale-[0.98] whitespace-nowrap"
            style={{
              minHeight: '44px',
              borderRadius: '10px',
              backgroundColor: showQuickLogVoice ? 'rgba(255, 255, 255, 0.72)' : 'transparent',
              boxShadow: showQuickLogVoice ? 'inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 3px rgba(0,0,0,0.05)' : 'none',
            }}
          >
            <span style={{ opacity: showQuickLogVoice ? 1 : 0.75, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
              <Mic size={16} color="#1a1a1a" />
            </span>
            <span style={{ fontSize: '13px', fontWeight: showQuickLogVoice ? 650 : 550, letterSpacing: '0.02em', color: '#1a1a1a' }}>
              Voice
            </span>
          </button>
          <div style={{ height: '1px', backgroundColor: 'rgba(0, 0, 0, 0.06)', margin: '2px 8px' }} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {menuItems.map((item, index) => {
              const isActive = currentPage === item.page;
              return (
                <React.Fragment key={item.label}>
                  <button
                    role="menuitem"
                    onClick={() => {
                      onNavigate?.(item.page);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 px-3 text-left transition-all duration-150 hover:bg-white/60 active:scale-[0.98] whitespace-nowrap"
                    style={{
                      minHeight: '44px',
                      borderRadius: '10px',
                      backgroundColor: isActive ? 'rgba(255, 255, 255, 0.72)' : 'transparent',
                      boxShadow: isActive ? 'inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 3px rgba(0,0,0,0.05)' : 'none',
                    }}
                  >
                    <span style={{ opacity: isActive ? 1 : 0.75, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                      <item.icon size={16} />
                    </span>
                    <span style={{ fontSize: '13px', fontWeight: isActive ? 650 : 550, letterSpacing: '0.02em', color: '#1a1a1a' }}>
                      {item.label}
                    </span>
                  </button>
                  {index < menuItems.length - 1 && (
                    <div style={{ height: '1px', backgroundColor: 'rgba(0, 0, 0, 0.06)', margin: '2px 8px' }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}
      {showQuickLogVoice && trackerMultiplier && (
        <QuickLogVoice
          multiplier={trackerMultiplier}
          onClose={() => onToggleQuickLogVoice?.()}
          onSuccess={() => { onToggleQuickLogVoice?.(); }}
        />
      )}
    </>
  );
};