// Simple line/solid icons (own drawings, 24px grid).
const I = ({ d, size = 16, fill = 'currentColor', stroke, sw = 2, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={stroke ? 'none' : fill} stroke={stroke ? 'currentColor' : 'none'} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {d ? <path d={d} /> : children}
  </svg>
);

export const Play = (p) => <I {...p} d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" />;
export const Pause = (p) => <I {...p}><rect x="5.5" y="4" width="4.5" height="16" rx="1.2" /><rect x="14" y="4" width="4.5" height="16" rx="1.2" /></I>;
export const Next = (p) => <I {...p}><path d="M5 5.2v13.6a.8.8 0 0 0 1.2.7L16 13v5.5a1 1 0 0 0 2 0v-13a1 1 0 0 0-2 0V11L6.2 4.5A.8.8 0 0 0 5 5.2z" /></I>;
export const Prev = (p) => <I {...p}><path d="M19 5.2v13.6a.8.8 0 0 1-1.2.7L8 13v5.5a1 1 0 0 1-2 0v-13a1 1 0 0 1 2 0V11l9.8-6.5a.8.8 0 0 1 1.2.7z" /></I>;
export const Shuffle = (p) => <I {...p} stroke sw={2} ><path d="M3 7h3.5c2.5 0 4 1.5 5.5 5s3 5 5.5 5H21" /><path d="M3 17h3.5c1.4 0 2.5-.5 3.4-1.4" /><path d="M14.1 8.4C15 7.5 16 7 17.5 7H21" /><path d="M18.5 4.5 21 7l-2.5 2.5" /><path d="M18.5 14.5 21 17l-2.5 2.5" /></I>;
export const Repeat = (p) => <I {...p} stroke sw={2}><path d="M4 12V9.5A3.5 3.5 0 0 1 7.5 6H19" /><path d="m16 3 3 3-3 3" /><path d="M20 12v2.5a3.5 3.5 0 0 1-3.5 3.5H5" /><path d="m8 21-3-3 3-3" /></I>;
export const Heart = (p) => <I {...p} stroke sw={2}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></I>;
export const HeartFill = (p) => <I {...p}><path d="M12 20.5s-8-4.9-8-10.7A4.6 4.6 0 0 1 12 6.9a4.6 4.6 0 0 1 8 2.9c0 5.8-8 10.7-8 10.7z" /></I>;
export const Plus = (p) => <I {...p} stroke sw={2}><path d="M12 5v14M5 12h14" /></I>;
export const PlusCircle = (p) => <I {...p} stroke sw={1.8}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></I>;
export const Check = (p) => <I {...p} stroke sw={2.4}><path d="m5 12.5 4.5 4.5L19 7.5" /></I>;
export const CheckCircle = (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="#000" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></I>;
export const Home = (p) => <I {...p} stroke sw={2}><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" /></I>;
export const HomeFill = (p) => <I {...p}><path d="M3.5 10.2 12 3.3l8.5 6.9V20a1.5 1.5 0 0 1-1.5 1.5h-5v-6.2h-4v6.2H5A1.5 1.5 0 0 1 3.5 20z" /></I>;
export const Search = (p) => <I {...p} stroke sw={2.2}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></I>;
export const Library = (p) => <I {...p} stroke sw={2}><path d="M4 4v16M9 4v16" /><path d="m14 4.5 5.5 15" /></I>;
export const Back = (p) => <I {...p} stroke sw={2.4}><path d="m15 5-7 7 7 7" /></I>;
export const Fwd = (p) => <I {...p} stroke sw={2.4}><path d="m9 5 7 7-7 7" /></I>;
export const More = (p) => <I {...p}><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></I>;
export const Queue = (p) => <I {...p} stroke sw={2}><path d="M4 6h12M4 11h12M4 16h7" /><path d="M16 14.5v5l4-2.5z" fill="currentColor" /></I>;
export const Mic = (p) => <I {...p} stroke sw={2}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></I>;
export const NowPlaying = (p) => <I {...p} stroke sw={2}><rect x="3.5" y="4" width="17" height="16" rx="2.5" /><path d="M14 4v16" /></I>;
export const Volume = ({ level = 2, ...p }) => (
  <I {...p} stroke sw={2}>
    <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor" />
    {level >= 1 && <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5" />}
    {level >= 2 && <path d="M18 7a7 7 0 0 1 0 10" />}
    {level === 0 && <path d="m16 9.5 5 5M21 9.5l-5 5" />}
  </I>
);
export const Mini = (p) => <I {...p} stroke sw={2}><rect x="3" y="5" width="18" height="14" rx="2.5" /><rect x="11.5" y="11.5" width="7" height="5" rx="1" fill="currentColor" /></I>;
export const Expand = (p) => <I {...p} stroke sw={2}><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></I>;
export const Close = (p) => <I {...p} stroke sw={2.2}><path d="M6 6l12 12M18 6 6 18" /></I>;
export const Clock = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></I>;
export const Pin = (p) => <I {...p} stroke sw={2}><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" /><path d="M12 14v7" /></I>;
export const PinAll = (p) => <I {...p} stroke sw={2}><rect x="2.5" y="5" width="9" height="7" rx="1.5" /><rect x="12.5" y="12" width="9" height="7" rx="1.5" /><path d="M14 5h5.5v4.5M10 19H4.5v-4.5" /></I>;
export const Radio = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="12" r="2" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 16.2a6 6 0 0 0 0-8.4M5 5a10 10 0 0 0 0 14M19 19a10 10 0 0 0 0-14" /></I>;
export const User = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></I>;
export const Album = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></I>;
export const Note = (p) => <I {...p} stroke sw={2}><path d="M9 18V5.5l11-2V16" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></I>;
export const List = (p) => <I {...p} stroke sw={2}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></I>;
export const Settings = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></I>;
export const Refresh = (p) => <I {...p} stroke sw={2.1}><path d="M20 11.5A8 8 0 0 0 5.6 7.2L4 9" /><path d="M4 4.5V9h4.5" /><path d="M4 12.5a8 8 0 0 0 14.4 4.3L20 15" /><path d="M20 19.5V15h-4.5" /></I>;
export const Undo = (p) => <I {...p} stroke sw={2.2}><path d="M4 5v5h5" /><path d="M4.6 10A8 8 0 1 1 4 13.5" /></I>;
export const Sparkle = (p) => <I {...p}><path d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5z" /><path d="M19 15.5c.25 1.9 1.1 2.75 3 3-1.9.25-2.75 1.1-3 3-.25-1.9-1.1-2.75-3-3 1.9-.25 2.75-1.1 3-3z" /></I>;
export const SmartShuffle = (p) => (
  <I {...p} stroke sw={2}>
    <path d="M3 7h3.5c2.5 0 4 1.5 5.5 5s3 5 5.5 5H20" /><path d="M3 17h3.5c1.4 0 2.5-.5 3.4-1.4" /><path d="M17.5 14.5 20 17l-2.5 2.5" />
    <path d="M17.5 2.5c.3 2 1.2 2.9 3.2 3.2-2 .3-2.9 1.2-3.2 3.2-.3-2-1.2-2.9-3.2-3.2 2-.3 2.9-1.2 3.2-3.2z" fill="currentColor" stroke="none" />
  </I>
);
export const Compass = (p) => <I {...p} stroke sw={2}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" fill="currentColor" /></I>;
export const Import = (p) => <I {...p} stroke sw={2}><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" /></I>;
export const Lock = (p) => <I {...p} stroke sw={2}><rect x="5" y="11" width="14" height="9.5" rx="2.5" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></I>;
export const LyricsScreen = (p) => <I {...p} stroke sw={2}><rect x="3" y="4" width="18" height="13" rx="2.5" /><path d="M7 9h10M8.5 12.5h7M9 21h6" /></I>;
export const PhoneIcon = (p) => <I {...p} stroke sw={2}><rect x="6.5" y="2.5" width="11" height="19" rx="2.8" /><path d="M10.5 18.3h3" /></I>;
export const Laptop = (p) => <I {...p} stroke sw={2}><rect x="4.5" y="4.5" width="15" height="10.5" rx="2" /><path d="M2 19h20" /></I>;
export const Screen = (p) => <I {...p} stroke sw={2}><rect x="2.5" y="4" width="19" height="12.5" rx="2" /><path d="M12 16.5V20M8 20.3h8" /></I>;
export const Devices = (p) => <I {...p} stroke sw={2}><path d="M20 8.5V6.5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h6.5" /><path d="M7.5 19.8h4" /><rect x="14.5" y="11" width="7" height="10" rx="1.8" /></I>;
export const Explicit = () => <span className="explicit">E</span>;
export const Equalizer = (p) => <I {...p} stroke sw={2}><path d="M5 20v-6M5 10V4M12 20v-9M12 7V4M19 20v-4M19 12V4" /><path d="M3 14h4M10 7h4M17 16h4" /></I>;
