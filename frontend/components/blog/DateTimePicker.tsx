'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AiOutlineCalendar, AiOutlineLeft, AiOutlineRight, AiOutlineUp, AiOutlineDown } from 'react-icons/ai';

// Themed replacement for <input type="datetime-local">.
// WHY custom: the browser's native calendar/clock popup can't be styled, so it
// looked out of place in the dark admin. The value format is unchanged
// ("YYYY-MM-DDTHH:mm", local wall-clock time, '' when empty), so PostForm's
// validation and submit logic didn't need to change.

interface DateTimePickerProps {
   id?: string;
   value: string;
   onChange: (value: string) => void;
   invalid?: boolean;
   describedBy?: string;
   disabled?: boolean;
}

interface Parts {
   year: number;
   month: number; // 0-11
   day: number;
   hours: number; // 0-23
   minutes: number;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MINUTE_STEP = 5;
// Time used when a day is picked before any time is chosen.
const DEFAULT_HOUR = 9;

// Gap between the trigger and the panel, and the minimum margin from the window edge.
const PANEL_GAP = 8;
const VIEWPORT_MARGIN = 12;

const pad = (n: number): string => String(n).padStart(2, '0');

const parse = (value: string): Parts | null => {
   const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
   if (!m) return null;
   return { year: +m[1], month: +m[2] - 1, day: +m[3], hours: +m[4], minutes: +m[5] };
};

const format = (p: Parts): string =>
   `${p.year}-${pad(p.month + 1)}-${pad(p.day)}T${pad(p.hours)}:${pad(p.minutes)}`;

const fromDate = (d: Date): Parts => ({
   year: d.getFullYear(),
   month: d.getMonth(),
   day: d.getDate(),
   hours: d.getHours(),
   minutes: d.getMinutes(),
});

const toDate = (p: Parts): Date => new Date(p.year, p.month, p.day, p.hours, p.minutes);

const sameDay = (a: Date, b: Date): boolean =>
   a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "in 3 hours", "in 2 days", "45 minutes ago". Rounds to the largest whole unit.
const relative = (target: Date, now: Date): string => {
   const diffMin = Math.round((target.getTime() - now.getTime()) / 60000);
   const abs = Math.abs(diffMin);
   const [n, unit] =
      abs < 60 ? [abs, 'minute'] : abs < 60 * 24 ? [Math.round(abs / 60), 'hour'] : [Math.round(abs / 1440), 'day'];
   const text = `${n} ${unit}${n === 1 ? '' : 's'}`;
   return diffMin >= 0 ? `in ${text}` : `${text} ago`;
};

// Quick picks: the times a post is usually scheduled for.
const presets = (now: Date): { label: string; date: Date }[] => {
   const inOneHour = new Date(now);
   inOneHour.setMinutes(0, 0, 0);
   inOneHour.setHours(inOneHour.getHours() + 1);
   const tonight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0);
   const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, DEFAULT_HOUR, 0);
   // Next Monday, never today (Sunday = 0, so Monday is +1, Monday itself is +7).
   const daysToMonday = ((8 - now.getDay()) % 7) || 7;
   const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToMonday, DEFAULT_HOUR, 0);
   return [
      { label: 'In 1 hour', date: inOneHour },
      // Hidden once 8 PM has passed today.
      ...(tonight > now ? [{ label: 'Tonight 8 PM', date: tonight }] : []),
      { label: 'Tomorrow 9 AM', date: tomorrow },
      { label: 'Next Mon 9 AM', date: monday },
   ];
};

const longDate = (d: Date): string =>
   d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const shortTime = (d: Date): string => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

const DateTimePicker = ({ id, value, onChange, invalid = false, describedBy, disabled = false }: DateTimePickerProps) => {
   const parts = parse(value);
   const selected = parts ? toDate(parts) : null;
   const [open, setOpen] = useState(false);
   // Month shown in the calendar (independent of the selection, so you can browse).
   const [view, setView] = useState(() => {
      const base = selected ?? new Date();
      return { year: base.getFullYear(), month: base.getMonth() };
   });
   const rootRef = useRef<HTMLDivElement>(null);
   const triggerRef = useRef<HTMLButtonElement>(null);
   // Re-read "now" each time the panel opens so presets and "today" stay right.
   const [now, setNow] = useState(() => new Date());
   const panelRef = useRef<HTMLDivElement>(null);
   const [panelStyle, setPanelStyle] = useState<CSSProperties>({ visibility: 'hidden' });

   // WHY position: fixed from the trigger's rect: the settings sidebar scrolls
   // (overflow-y: auto), which would clip an absolutely positioned dropdown.
   // Right-aligned to the trigger so it opens toward the editor, and flipped
   // above the trigger when there isn't room below.
   useLayoutEffect(() => {
      if (!open) return;
      const place = () => {
         const trigger = triggerRef.current?.getBoundingClientRect();
         const panel = panelRef.current;
         if (!trigger || !panel) return;
         const { offsetWidth: w, offsetHeight: h } = panel;
         const vw = window.innerWidth;
         const vh = window.innerHeight;
         let left = trigger.right - w;
         left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - w - VIEWPORT_MARGIN));
         const below = trigger.bottom + PANEL_GAP;
         const above = trigger.top - PANEL_GAP - h;
         const top =
            below + h <= vh - VIEWPORT_MARGIN || above < VIEWPORT_MARGIN
               ? Math.min(below, Math.max(VIEWPORT_MARGIN, vh - h - VIEWPORT_MARGIN))
               : above;
         setPanelStyle({ top, left });
      };
      place();
      // capture: true also catches scrolls of the sidebar, not just the window.
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
      return () => {
         window.removeEventListener('scroll', place, true);
         window.removeEventListener('resize', place);
      };
   }, [open]);

   // Close on outside click and on Escape (focus goes back to the trigger).
   useEffect(() => {
      if (!open) return;
      const onPointer = (e: PointerEvent) => {
         if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
      };
      const onKey = (e: KeyboardEvent) => {
         if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            triggerRef.current?.focus();
         }
      };
      document.addEventListener('pointerdown', onPointer);
      document.addEventListener('keydown', onKey);
      return () => {
         document.removeEventListener('pointerdown', onPointer);
         document.removeEventListener('keydown', onKey);
      };
   }, [open]);

   const toggle = () => {
      if (!open) {
         setNow(new Date());
         setPanelStyle({ visibility: 'hidden' }); // measured before it's shown
         const base = selected ?? new Date();
         setView({ year: base.getFullYear(), month: base.getMonth() });
      }
      setOpen((o) => !o);
   };

   const emit = (p: Parts) => onChange(format(p));

   // 6 weeks x 7 days, starting on the Sunday on or before the 1st.
   const cells = useMemo(() => {
      const first = new Date(view.year, view.month, 1);
      const start = new Date(view.year, view.month, 1 - first.getDay());
      return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
   }, [view]);

   const shiftMonth = (delta: number) =>
      setView((v) => {
         const d = new Date(v.year, v.month + delta, 1);
         return { year: d.getFullYear(), month: d.getMonth() };
      });

   const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

   const pickDay = (d: Date) => {
      // Keep the chosen time; with none yet, use 9 AM (or the next hour if that's already past today).
      let hours = parts?.hours ?? DEFAULT_HOUR;
      let minutes = parts?.minutes ?? 0;
      if (!parts && sameDay(d, now) && now.getHours() >= DEFAULT_HOUR) {
         hours = Math.min(now.getHours() + 1, 23);
         minutes = 0;
      }
      emit({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), hours, minutes });
      if (d.getMonth() !== view.month) setView({ year: d.getFullYear(), month: d.getMonth() });
   };

   // Time edits need a day; fall back to today.
   const base: Parts = parts ?? { ...fromDate(now), hours: DEFAULT_HOUR, minutes: 0 };
   const hour12 = base.hours % 12 === 0 ? 12 : base.hours % 12;
   const isPm = base.hours >= 12;

   const stepHour = (delta: number) => emit({ ...base, hours: (base.hours + delta + 24) % 24 });
   const stepMinute = (delta: number) => {
      // Snap to the 5-minute grid first so steps land on :00, :05, ...
      const snapped = Math.round(base.minutes / MINUTE_STEP) * MINUTE_STEP;
      emit({ ...base, minutes: (snapped + delta * MINUTE_STEP + 60) % 60 });
   };
   const setMeridiem = (pm: boolean) => {
      if (pm === isPm) return;
      emit({ ...base, hours: base.hours + (pm ? 12 : -12) });
   };

   // Arrow keys on a time readout step it, like a native spinbutton.
   const spinKeys = (step: (delta: number) => void) => (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowUp') {
         e.preventDefault();
         step(1);
      } else if (e.key === 'ArrowDown') {
         e.preventDefault();
         step(-1);
      }
   };

   const monthLabel = new Date(view.year, view.month, 1).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
   });
   const isPast = !!selected && selected.getTime() <= now.getTime();

   return (
      <div className={`dtp ${open ? 'is-open' : ''}`} ref={rootRef}>
         <button
            id={id}
            ref={triggerRef}
            type="button"
            className={`dtp_trigger ${invalid ? 'is-invalid' : ''} ${selected ? '' : 'is-empty'}`}
            onClick={toggle}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby={describedBy}
            disabled={disabled}
         >
            <span className="dtp_trigger_icon" aria-hidden>
               <AiOutlineCalendar />
            </span>
            {selected ? (
               <span className="dtp_trigger_text">
                  <span className="dtp_trigger_date">{longDate(selected)}</span>
                  <span className="dtp_trigger_time">{shortTime(selected)}</span>
               </span>
            ) : (
               <span className="dtp_trigger_text">Pick a date and time</span>
            )}
         </button>

         {open && (
            <div
               ref={panelRef}
               className="dtp_panel"
               style={panelStyle}
               role="dialog"
               aria-label="Choose publish date and time"
            >
               <div className="dtp_presets">
                  {presets(now).map((p) => (
                     <button
                        key={p.label}
                        type="button"
                        className="dtp_chip"
                        onClick={() => {
                           emit(fromDate(p.date));
                           setView({ year: p.date.getFullYear(), month: p.date.getMonth() });
                        }}
                     >
                        {p.label}
                     </button>
                  ))}
               </div>

               <div className="dtp_head">
                  <button type="button" className="dtp_nav" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                     <AiOutlineLeft />
                  </button>
                  <span className="dtp_month" aria-live="polite">
                     {monthLabel}
                  </span>
                  <button type="button" className="dtp_nav" onClick={() => shiftMonth(1)} aria-label="Next month">
                     <AiOutlineRight />
                  </button>
               </div>

               <div className="dtp_grid" role="grid">
                  {WEEKDAYS.map((w) => (
                     <span key={w} className="dtp_weekday" aria-hidden>
                        {w}
                     </span>
                  ))}
                  {cells.map((d) => {
                     const outside = d.getMonth() !== view.month;
                     const past = d < startOfToday;
                     const isSel = !!selected && sameDay(d, selected);
                     const isToday = sameDay(d, now);
                     return (
                        <button
                           key={d.toISOString()}
                           type="button"
                           className={[
                              'dtp_day',
                              outside && 'is-outside',
                              isToday && 'is-today',
                              isSel && 'is-selected',
                           ]
                              .filter(Boolean)
                              .join(' ')}
                           onClick={() => pickDay(d)}
                           // WHY disabled: scheduling only makes sense forward in time.
                           disabled={past}
                           aria-pressed={isSel}
                           aria-label={longDate(d)}
                        >
                           {d.getDate()}
                        </button>
                     );
                  })}
               </div>

               <div className="dtp_time">
                  <span className="dtp_time_label">Time</span>
                  <div className="dtp_spin">
                     <button type="button" className="dtp_spin_btn" onClick={() => stepHour(1)} aria-label="Hour up">
                        <AiOutlineUp />
                     </button>
                     <span
                        className="dtp_spin_value"
                        role="spinbutton"
                        tabIndex={0}
                        aria-label="Hour"
                        aria-valuenow={hour12}
                        aria-valuemin={1}
                        aria-valuemax={12}
                        onKeyDown={spinKeys(stepHour)}
                     >
                        {pad(hour12)}
                     </span>
                     <button type="button" className="dtp_spin_btn" onClick={() => stepHour(-1)} aria-label="Hour down">
                        <AiOutlineDown />
                     </button>
                  </div>
                  <span className="dtp_colon" aria-hidden>
                     :
                  </span>
                  <div className="dtp_spin">
                     <button type="button" className="dtp_spin_btn" onClick={() => stepMinute(1)} aria-label="Minutes up">
                        <AiOutlineUp />
                     </button>
                     <span
                        className="dtp_spin_value"
                        role="spinbutton"
                        tabIndex={0}
                        aria-label="Minutes"
                        aria-valuenow={base.minutes}
                        aria-valuemin={0}
                        aria-valuemax={59}
                        onKeyDown={spinKeys(stepMinute)}
                     >
                        {pad(base.minutes)}
                     </span>
                     <button
                        type="button"
                        className="dtp_spin_btn"
                        onClick={() => stepMinute(-1)}
                        aria-label="Minutes down"
                     >
                        <AiOutlineDown />
                     </button>
                  </div>
                  <div className="dtp_meridiem" role="group" aria-label="AM or PM">
                     <button type="button" className={!isPm ? 'is-active' : ''} onClick={() => setMeridiem(false)} aria-pressed={!isPm}>
                        AM
                     </button>
                     <button type="button" className={isPm ? 'is-active' : ''} onClick={() => setMeridiem(true)} aria-pressed={isPm}>
                        PM
                     </button>
                  </div>
               </div>

               <div className="dtp_foot">
                  <span className={`dtp_summary ${isPast ? 'is-past' : ''}`} role="status">
                     {selected
                        ? isPast
                           ? 'That time has passed. Pick a later one.'
                           : `Goes live ${relative(selected, now)}`
                        : 'No time picked yet'}
                  </span>
                  <div className="dtp_foot_actions">
                     {selected && (
                        <button type="button" className="dtp_link" onClick={() => onChange('')}>
                           Clear
                        </button>
                     )}
                     <button
                        type="button"
                        className="dtp_done"
                        onClick={() => {
                           setOpen(false);
                           triggerRef.current?.focus();
                        }}
                     >
                        Done
                     </button>
                  </div>
               </div>
            </div>
         )}
      </div>
   );
};

export default DateTimePicker;
