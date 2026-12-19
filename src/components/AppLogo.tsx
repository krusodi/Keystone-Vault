import { useEffect, useState } from 'react';
import {
  Briefcase,
  Cloud,
  Code2,
  Database,
  Folder,
  Globe,
  Mail,
  MessageSquare,
  Palette,
  ShieldCheck,
  Terminal,
  Wallet,
} from 'lucide-react';
import { getMonogramGradient } from '../lib/categoryTheme';
import { getFaviconUrl, isSafeImageUrl } from '../lib/urlSafety';
import type { LogoType, PresetIconKey } from '../types/vault';

interface AppLogoProps {
  name: string;
  logoType: LogoType;
  logoValue: string;
  targetUrl: string;
  size?: 'sm' | 'md' | 'lg';
}

export const PRESET_ICONS: Array<{
  key: PresetIconKey;
  label: string;
  Icon: typeof Globe;
}> = [
  { key: 'globe', label: 'เว็บแอป', Icon: Globe },
  { key: 'code', label: 'โค้ด/IDE', Icon: Code2 },
  { key: 'briefcase', label: 'งาน/ออฟฟิศ', Icon: Briefcase },
  { key: 'wallet', label: 'การเงิน', Icon: Wallet },
  { key: 'message', label: 'แชท/ทีม', Icon: MessageSquare },
  { key: 'cloud', label: 'คลาวด์', Icon: Cloud },
  { key: 'shield', label: 'ความปลอดภัย', Icon: ShieldCheck },
  { key: 'terminal', label: 'เทอร์มินัล', Icon: Terminal },
  { key: 'database', label: 'ฐานข้อมูล', Icon: Database },
  { key: 'palette', label: 'ออกแบบ', Icon: Palette },
  { key: 'mail', label: 'อีเมล', Icon: Mail },
  { key: 'folder', label: 'ไฟล์', Icon: Folder },
];

export const PRESET_TONES: Array<{
  key: string;
  label: string;
  bgClass: string;
  textClass: string;
  swatchClass: string;
}> = [
  {
    key: 'cobalt',
    label: 'ฟ้าท้องฟ้า',
    bgClass: 'bg-gradient-to-br from-[#65C7F7] to-sky-500 border-[#A7D8F5]/80 shadow-sm shadow-[#65C7F7]/30',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#65C7F7] to-sky-500',
  },
  {
    key: 'emerald',
    label: 'เขียวมิ้นท์',
    bgClass: 'bg-gradient-to-br from-[#52C997] to-teal-500 border-[#B8E8CE] shadow-sm shadow-[#B8E8CE]/60',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#52C997] to-teal-500',
  },
  {
    key: 'violet',
    label: 'ม่วงลาเวนเดอร์',
    bgClass: 'bg-gradient-to-br from-[#A78BFA] to-[#8B7CF6] border-[#D8C9FF] shadow-sm shadow-[#D8C9FF]/60',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#A78BFA] to-[#8B7CF6]',
  },
  {
    key: 'amber',
    label: 'เหลืองพาสเทล',
    bgClass: 'bg-gradient-to-br from-[#FBBF24] to-[#FB923C] border-[#FFE69A] shadow-sm shadow-[#FFE69A]/70',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#FBBF24] to-[#FB923C]',
  },
  {
    key: 'rose',
    label: 'ชมพูนมสด',
    bgClass: 'bg-gradient-to-br from-[#F98EB2] to-[#F472B6] border-[#FFBFD3] shadow-sm shadow-[#FFBFD3]/70',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#F98EB2] to-[#F472B6]',
  },
  {
    key: 'cyan',
    label: 'ฟ้าเบบี้บลู',
    bgClass: 'bg-gradient-to-br from-[#38BDF8] to-[#65C7F7] border-[#A7D8F5] shadow-sm shadow-[#A7D8F5]/70',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-[#38BDF8] to-[#65C7F7]',
  },
  {
    key: 'slate',
    label: 'เทาอบอุ่น',
    bgClass: 'bg-gradient-to-br from-slate-500 to-slate-700 border-slate-400/50 shadow-sm shadow-slate-500/20',
    textClass: 'text-white',
    swatchClass: 'bg-gradient-to-br from-slate-500 to-slate-700',
  },
];

export function AppLogo({
  name,
  logoType,
  logoValue,
  targetUrl,
  size = 'md',
}: AppLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const sizeClass =
    size === 'sm'
      ? 'w-10 h-10 rounded-[12px]'
      : size === 'lg'
        ? 'w-16 h-16 rounded-[18px]'
        : 'w-12 h-12 rounded-[14px]';

  const iconSizeClass =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5';

  let resolvedSrc: string | null = null;
  if (logoType === 'upload' && isSafeImageUrl(logoValue)) {
    resolvedSrc = logoValue;
  } else if (logoType === 'url' && isSafeImageUrl(logoValue)) {
    resolvedSrc = logoValue;
  } else if (logoType === 'favicon') {
    resolvedSrc = getFaviconUrl(logoValue || targetUrl);
  }

  useEffect(() => {
    setImgFailed(false);
  }, [logoType, logoValue, targetUrl]);

  if (resolvedSrc && !imgFailed) {
    return (
      <div
        className={`${sizeClass} shrink-0 overflow-hidden border-2 border-[#A7D8F5]/65 bg-white dark:border-slate-700/90 dark:bg-slate-800 shadow-xs flex items-center justify-center transition-shadow`}
      >
        <img
          src={resolvedSrc}
          alt={`โลโก้ ${name}`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain p-1.5"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  if (logoType === 'preset_icon') {
    const [iconKey, toneKey] = (logoValue || 'globe:cobalt').split(':');
    const preset = PRESET_ICONS.find((p) => p.key === iconKey) ?? PRESET_ICONS[0];
    const tone = PRESET_TONES.find((t) => t.key === toneKey) ?? PRESET_TONES[0];
    const Icon = preset.Icon;

    return (
      <div
        className={`${sizeClass} shrink-0 border-2 flex items-center justify-center transition-shadow ${tone.bgClass} ${tone.textClass}`}
        aria-label={`ไอคอน ${name}`}
      >
        <Icon className={iconSizeClass} />
      </div>
    );
  }

  // Colorful deterministic monogram fallback when favicon/image fails or is missing
  const initial = (name.trim().charAt(0) || 'A').toUpperCase();
  const gradientClass = getMonogramGradient(name);
  return (
    <div
      className={`${sizeClass} shrink-0 bg-gradient-to-br ${gradientClass} text-white shadow-sm flex items-center justify-center font-semibold ${
        size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-sm' : 'text-base'
      }`}
      aria-label={`ตัวอักษรย่อ ${name}`}
    >
      {initial}
    </div>
  );
}
