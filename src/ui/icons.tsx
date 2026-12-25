import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 18, sw = 2.4): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: sw, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
});

export const IconBack = ({ size, ...p }: P) => <svg {...base(size, 2.6)} {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></svg>;
export const IconArrow = ({ size, ...p }: P) => <svg {...base(size, 3)} {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
export const IconClose = ({ size, ...p }: P) => <svg {...base(size, 2.8)} {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const IconCheck = ({ size, ...p }: P) => <svg {...base(size, 3.4)} {...p}><path d="M5 12l5 5L20 7" /></svg>;
export const IconShare = ({ size, ...p }: P) => <svg {...base(size, 2.6)} {...p}><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>;
export const IconCalendar = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M12 13v5M9.5 15.5h5" /></svg>;
export const IconCamera = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
export const IconPencil = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
export const IconCopy = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>;
export const IconClock = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
export const IconPin = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>;
export const IconUsers = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.8 2.6 3 5.2" /></svg>;
export const IconDownload = ({ size, ...p }: P) => <svg {...base(size, 2.6)} {...p}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>;
export const IconSend = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><path d="M21 3L3 10.5l7 2.5 2.5 7z" /><path d="M10 13l11-10" /></svg>;
export const IconMinus = ({ size, ...p }: P) => <svg {...base(size, 3)} {...p}><path d="M5 12h14" /></svg>;
export const IconPlus = ({ size, ...p }: P) => <svg {...base(size, 3)} {...p}><path d="M12 5v14M5 12h14" /></svg>;
export const IconUnlock = ({ size, ...p }: P) => <svg {...base(size, 3)} {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></svg>;
export const IconUpload = ({ size, ...p }: P) => <svg {...base(size, 2.6)} {...p}><path d="M12 16V4M7 9l5-5 5 5M5 21h14" /></svg>;
export const IconAlert = ({ size, ...p }: P) => <svg {...base(size, 3)} {...p}><path d="M12 6v8M12 18.5v.01" /></svg>;
export const IconCrown = ({ size, ...p }: P) => <svg {...base(size, 2.2)} {...p}><path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z" /></svg>;

export const GoogleG = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
