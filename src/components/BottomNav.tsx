"use client";

import { CalendarDays, Compass, PieChart, Settings, Target } from "lucide-react";
import { motion } from "framer-motion";

export type AppTab = "today" | "weekly" | "monthly" | "goals";

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenSettings: () => void;
}

const TABS: { id: AppTab; label: string; icon: typeof Compass }[] = [
  { id: "today", label: "Today", icon: Compass },
  { id: "weekly", label: "Weekly", icon: CalendarDays },
  { id: "monthly", label: "Monthly", icon: PieChart },
  { id: "goals", label: "Goals", icon: Target },
];

export function BottomNav({ activeTab, onSelectTab, onOpenSettings }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--pf-border)] bg-[var(--pf-surface)]/92 backdrop-blur-xl safe-bottom"
    >
      <div className="mx-auto flex max-w-xl items-center justify-around px-2 pt-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex min-w-[62px] flex-col items-center gap-0.5 rounded-2xl px-3 py-1.5 text-[11px] font-semibold transition ${
                active
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-[var(--pf-muted)] hover:text-[var(--pf-text)]"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-2xl bg-emerald-500/10"
                />
              )}
              <Icon className="relative z-10 h-5 w-5" strokeWidth={active ? 2.4 : 2} />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="flex min-w-[54px] flex-col items-center gap-0.5 rounded-2xl px-2.5 py-1.5 text-[11px] font-semibold text-[var(--pf-muted)] transition hover:text-[var(--pf-text)]"
        >
          <Settings className="h-5 w-5" strokeWidth={2} />
          <span>Setup</span>
        </button>
      </div>
    </nav>
  );
}
