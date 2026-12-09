import { useEffect, useRef, useState } from 'react';
import { X, Check } from 'lucide-react';

export default function EraThemePicker({ epochs, classicThemes, currentTheme, autoTheme, onAutoThemeChange, reduced, onSelect, onClose }) {
  const dialog = useRef(null);
  const [category, setCategory] = useState('epochs');
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element.querySelector('button')?.focus();
    const handleKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key === 'Tab') {
        const buttons = [...element.querySelectorAll('button:not([disabled])')];
        const first = buttons[0]; const last = buttons.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    element.addEventListener('keydown', handleKey);
    return () => { element.removeEventListener('keydown', handleKey); previous?.focus(); };
  }, [onClose]);
  return <div className="era-modal-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} className="era-modal" role="dialog" aria-modal="true" aria-labelledby="era-title" aria-describedby="era-description">
      <header className="era-modal-heading"><div><div className="war-eyebrow">FIFTEEN AGES · ONE EMPIRE</div><h2 id="era-title">选择你的时代</h2><p id="era-description">从荒野初火到机械纪元，为下一场征途换上新的风景。</p></div><button className="era-close" aria-label="关闭主题选择" onClick={onClose}><X size={22} /></button></header>
      <div className="era-auto-row"><div><strong>时代自动切换</strong><small>{reduced ? '系统减少动态效果已暂停轮换' : '每 30 秒进入下一个时代 · 柔和叠化'}</small></div><button type="button" role="switch" aria-checked={autoTheme} aria-label="时代自动切换" onClick={onAutoThemeChange}>{autoTheme ? '已开启' : '已关闭'}</button></div>
      <div className="era-filter" aria-label="主题分类"><button aria-pressed={category === 'epochs'} onClick={() => setCategory('epochs')}>帝国十五时代 <small>15</small></button><button aria-pressed={category === 'classic'} onClick={() => setCategory('classic')}>经典配色 <small>{Object.keys(classicThemes).length}</small></button></div>
      <div className="era-modal-scroll custom-scrollbar">
        {category === 'epochs' ? <div className="era-theme-grid">{epochs.map(epoch => <button key={epoch.id} className={`era-theme-card ${currentTheme === epoch.id ? 'selected' : ''}`} aria-pressed={currentTheme === epoch.id} aria-label={`${epoch.name}，${epoch.subtitle}`} onClick={() => onSelect(epoch.id)} style={{ '--card-accent': epoch.color }}>
          <img src={epoch.thumbnail} alt="" loading="lazy" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} />
          <span className="era-card-shade" /><span className="era-card-number">{String(epoch.number).padStart(2, '0')}</span>
          {currentTheme === epoch.id && <Check className="era-selected" size={19} aria-label="已选择" />}
          <span className="era-card-copy"><strong>{epoch.name}</strong><small>{epoch.subtitle}</small></span>
        </button>)}</div> : <div className="era-classic-grid">{Object.entries(classicThemes).map(([id, theme]) => <button className={`era-classic-card bg-gradient-to-br ${theme.bg}`} key={id} aria-pressed={currentTheme === id} onClick={() => onSelect(id)}><span aria-hidden="true">{theme.icon}</span><strong>{theme.name}</strong><small>{theme.description}</small></button>)}</div>}
      </div>
      <footer className="era-modal-footer"><span>原创时代概念画 · 仅改变视觉主题</span><span>手动选择将暂停轮换</span></footer>
    </div>
  </div>;
}
