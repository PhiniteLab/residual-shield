import { type ReactNode } from 'react';

export function PanelCard({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-cyan-400/20 bg-slate-900/55 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      <header className="mb-2 flex items-center justify-between border-b border-slate-700/70 pb-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">{title}</span>
        {badge}
      </header>
      {children}
    </section>
  );
}
