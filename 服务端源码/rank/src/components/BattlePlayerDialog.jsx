import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import PlayerProfile from '../pages/PlayerProfile';
import '../pages/BattleReport.css';

export default function BattlePlayerDialog({ player, onClose, returnLabel = '战报' }) {
  const dialog = useRef(null);
  const close = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element.showModal();
    close.current?.focus();
    return () => { element.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<dialog ref={dialog} className="battle-player-dialog" aria-labelledby="battle-player-dialog-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="battle-player-dialog-header"><div><h2 id="battle-player-dialog-title">玩家详情</h2><span>{player.name} · 按 Esc 返回{returnLabel}</span></div><button ref={close} type="button" aria-label="关闭玩家详情" onClick={onClose}><X size={22} /></button></header>
    <div className="battle-player-dialog-scroll"><PlayerProfile key={player.id} playerId={player.id} onClose={onClose} returnLabel={returnLabel} /></div>
  </dialog>, document.body);
}
