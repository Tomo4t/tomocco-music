import { createRoot } from 'react-dom/client';
import './styles.css';

const isMini = location.hash === '#mini';
const isBadge = location.hash === '#badge';
const isLyrics = location.hash === '#lyrics';
const isLBadge = location.hash === '#lbadge';
const isPop = location.hash === '#mini-pop';
const isLEdit = location.hash === '#lyrics-edit';
document.documentElement.classList.add(isPop ? 'is-lyrics' : isLEdit ? 'is-lyrics' : isLBadge ? 'is-badge' : isLyrics ? 'is-lyrics' : isBadge ? 'is-badge' : isMini ? 'is-mini' : 'is-main');
if (window.tm?.phone || location.hash === '#phone') document.documentElement.classList.add('is-phone');
document.documentElement.classList.add(navigator.userAgent.includes('Mac') ? 'os-mac' : 'os-other');

const root = createRoot(document.getElementById('root'));
if (isPop) import('./components/MiniExtras.jsx').then(({ MiniPop }) => root.render(<MiniPop />));
else if (isLEdit) import('./LyricsOverlay.jsx').then(({ LyricsEditorWindow }) => root.render(<LyricsEditorWindow />));
else if (isLBadge) import('./LyricsOverlay.jsx').then(({ LyricsBadge }) => root.render(<LyricsBadge />));
else if (isLyrics) import('./LyricsOverlay.jsx').then(({ default: L }) => root.render(<L />));
else if (isBadge) import('./Mini.jsx').then(({ Badge }) => root.render(<Badge />));
else if (isMini) import('./Mini.jsx').then(({ default: Mini }) => root.render(<Mini />));
else import('./App.jsx').then(({ default: App }) => root.render(<App />));
