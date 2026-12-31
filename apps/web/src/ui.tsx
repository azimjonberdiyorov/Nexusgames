import { motion } from 'framer-motion';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';

export const Button = ({ ghost, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { ghost?: boolean }) => (
  <button {...p} className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-95 disabled:opacity-40 ${
    ghost ? 'border border-line bg-card' : 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'} ${className}`} />
);

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl border border-line bg-card p-4 ${className}`}>{children}</motion.div>
);

export const Chips = ({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) => (
  <div className="flex gap-2 overflow-x-auto pb-1">
    {items.map(([id, label]) => (
      <button key={id} onClick={() => onChange(id)}
        className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${value === id ? 'border-violet-500 bg-violet-600 text-white' : 'border-line bg-card'}`}>{label}</button>
    ))}
  </div>
);

export const Title = ({ children, onBack }: { children: ReactNode; onBack?: () => void }) => (
  <div className="flex items-center gap-2">
    {onBack && <button onClick={onBack} aria-label="back" className="rounded-full border border-line bg-card p-2"><ChevronLeft size={18} /></button>}
    <h1 className="text-xl font-bold">{children}</h1>
  </div>
);

export const Dialog = ({ children }: { children: ReactNode }) => (
  <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-6">
    <Card className="w-full max-w-xs space-y-3 text-center">{children}</Card>
  </div>
);

export const Avatar = ({ name, url, size = 40 }: { name: string; url?: string | null; size?: number }) =>
  url ? <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <span className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 font-bold text-white" style={{ width: size, height: size }}>{name.slice(0, 1).toUpperCase()}</span>;
