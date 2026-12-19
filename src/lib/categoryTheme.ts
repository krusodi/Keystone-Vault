export interface CategoryVisualTheme {
  topBarClass: string;
  tileBorderClass: string;
  tileHoverClass: string;
  iconGlowClass: string;
  textAccentClass: string;
  softSurfaceClass: string;
  monogramClass: string;
}

const CATEGORY_THEMES: Array<{ keywords: string[]; theme: CategoryVisualTheme }> = [
  {
    keywords: ['งาน', 'work', 'office', 'เรียน', 'school', 'วิชา'],
    theme: {
      topBarClass: 'from-[#65C7F7] via-[#A7D8F5] to-[#B8E8CE]',
      tileBorderClass: 'border-[#A7D8F5]/80 dark:border-sky-800/70',
      tileHoverClass:
        'hover:border-[#65C7F7] dark:hover:border-sky-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#EBF7FE] dark:hover:from-slate-900 dark:hover:to-sky-950/35 hover:shadow-[0_14px_28px_-10px_rgba(101,199,247,0.45)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#A7D8F5]/60',
      textAccentClass: 'text-sky-700 dark:text-sky-300',
      softSurfaceClass: 'bg-[#A7D8F5]/25 dark:bg-sky-950/40',
      monogramClass: 'from-[#65C7F7] to-sky-500',
    },
  },
  {
    keywords: ['พัฒนา', 'dev', 'code', 'tech', 'ซอฟต์แวร์', 'คอม'],
    theme: {
      topBarClass: 'from-[#D8C9FF] via-[#A7D8F5] to-[#C4B5FD]',
      tileBorderClass: 'border-[#D8C9FF]/90 dark:border-violet-800/70',
      tileHoverClass:
        'hover:border-[#B69DFF] dark:hover:border-violet-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#F3EEFF] dark:hover:from-slate-900 dark:hover:to-violet-950/35 hover:shadow-[0_14px_28px_-10px_rgba(182,157,255,0.45)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#D8C9FF]/70',
      textAccentClass: 'text-violet-700 dark:text-violet-300',
      softSurfaceClass: 'bg-[#D8C9FF]/30 dark:bg-violet-950/40',
      monogramClass: 'from-[#A78BFA] to-[#8B7CF6]',
    },
  },
  {
    keywords: ['การเงิน', 'ธนาคาร', 'finance', 'bank', 'money', 'สหกรณ์'],
    theme: {
      topBarClass: 'from-[#B8E8CE] via-[#86EFAC] to-[#A7D8F5]',
      tileBorderClass: 'border-[#B8E8CE] dark:border-emerald-800/70',
      tileHoverClass:
        'hover:border-[#6FD1A3] dark:hover:border-emerald-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#ECFBF3] dark:hover:from-slate-900 dark:hover:to-emerald-950/35 hover:shadow-[0_14px_28px_-10px_rgba(111,209,163,0.42)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#B8E8CE]/75',
      textAccentClass: 'text-emerald-700 dark:text-emerald-300',
      softSurfaceClass: 'bg-[#B8E8CE]/35 dark:bg-emerald-950/40',
      monogramClass: 'from-[#4EC995] to-teal-500',
    },
  },
  {
    keywords: ['ออกแบบ', 'design', 'art', 'creative', 'ศิลปะ'],
    theme: {
      topBarClass: 'from-[#FFBFD3] via-[#FFD2B5] to-[#FFE69A]',
      tileBorderClass: 'border-[#FFBFD3]/90 dark:border-pink-800/70',
      tileHoverClass:
        'hover:border-[#FF97B8] dark:hover:border-pink-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#FFF0F5] dark:hover:from-slate-900 dark:hover:to-pink-950/35 hover:shadow-[0_14px_28px_-10px_rgba(255,151,184,0.42)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#FFBFD3]/70',
      textAccentClass: 'text-pink-700 dark:text-pink-300',
      softSurfaceClass: 'bg-[#FFBFD3]/30 dark:bg-pink-950/40',
      monogramClass: 'from-[#F98EB2] to-[#FB923C]',
    },
  },
  {
    keywords: ['โซเชียล', 'สื่อสาร', 'chat', 'social', 'mail', 'อีเมล', 'จดหมาย'],
    theme: {
      topBarClass: 'from-[#FFE69A] via-[#FFD2B5] to-[#FFBFD3]',
      tileBorderClass: 'border-[#FFE69A] dark:border-amber-800/70',
      tileHoverClass:
        'hover:border-[#F8C95B] dark:hover:border-amber-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#FFF9E6] dark:hover:from-slate-900 dark:hover:to-amber-950/35 hover:shadow-[0_14px_28px_-10px_rgba(248,201,91,0.42)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#FFE69A]/75',
      textAccentClass: 'text-amber-700 dark:text-amber-300',
      softSurfaceClass: 'bg-[#FFE69A]/35 dark:bg-amber-950/40',
      monogramClass: 'from-[#FBBF24] to-[#FB923C]',
    },
  },
  {
    keywords: ['คลาวด์', 'เซิร์ฟเวอร์', 'cloud', 'server', 'infra', 'สื่อ'],
    theme: {
      topBarClass: 'from-[#65C7F7] via-[#D8C9FF] to-[#FFBFD3]',
      tileBorderClass: 'border-[#A7D8F5]/85 dark:border-cyan-800/70',
      tileHoverClass:
        'hover:border-[#65C7F7] dark:hover:border-cyan-500/80 hover:bg-gradient-to-b hover:from-white hover:to-[#EEF8FF] dark:hover:from-slate-900 dark:hover:to-cyan-950/35 hover:shadow-[0_14px_28px_-10px_rgba(101,199,247,0.42)]',
      iconGlowClass: 'group-hover:ring-4 group-hover:ring-[#A7D8F5]/70',
      textAccentClass: 'text-sky-700 dark:text-cyan-300',
      softSurfaceClass: 'bg-[#A7D8F5]/25 dark:bg-cyan-950/40',
      monogramClass: 'from-[#38BDF8] to-[#65C7F7]',
    },
  },
];

const FALLBACK_THEMES: CategoryVisualTheme[] = CATEGORY_THEMES.map((entry) => entry.theme);

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getCategoryTheme(category: string): CategoryVisualTheme {
  const lower = category.trim().toLowerCase();
  for (const entry of CATEGORY_THEMES) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return entry.theme;
    }
  }
  const idx = hashString(lower || 'default') % FALLBACK_THEMES.length;
  return FALLBACK_THEMES[idx];
}

const MONOGRAM_GRADIENTS = [
  'from-[#65C7F7] to-sky-500',
  'from-[#4EC995] to-teal-500',
  'from-[#A78BFA] to-[#8B7CF6]',
  'from-[#F98EB2] to-[#F472B6]',
  'from-[#FBBF24] to-[#FB923C]',
  'from-[#38BDF8] to-[#818CF8]',
];

export function getMonogramGradient(name: string): string {
  const idx = hashString(name.trim().toLowerCase() || 'a') % MONOGRAM_GRADIENTS.length;
  return MONOGRAM_GRADIENTS[idx];
}
