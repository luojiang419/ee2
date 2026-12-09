import { createContext, useContext, useEffect, useRef, useState } from 'react';

const Context = createContext(null);

export function MatchmakingProvider({ children }) {
  const [lobbyUsers, setLobbyUsers] = useState([]);
  const [redTeam, setRedTeam] = useState([]);
  const [blueTeam, setBlueTeam] = useState([]);
  const [matchStatus, setMatchStatus] = useState('idle');
  const [timer, setTimer] = useState(0);
  const startedAt = useRef(null);

  useEffect(() => {
    if (matchStatus !== 'playing' || !startedAt.current) return undefined;
    const tick = () => setTimer(Math.floor((Date.now() - startedAt.current) / 1000));
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [matchStatus]);

  const startTimer = () => { startedAt.current = Date.now() - timer * 1000; setMatchStatus('playing'); };
  const stopTimer = () => setMatchStatus('ended');
  const resetTimer = () => { startedAt.current = null; setTimer(0); };
  const resetMatchOnly = () => { stopTimer(); };
  const resetMatch = () => { resetTimer(); setMatchStatus('idle'); setRedTeam([]); setBlueTeam([]); setLobbyUsers([]); };
  return <Context.Provider value={{ lobbyUsers, setLobbyUsers, redTeam, setRedTeam, blueTeam, setBlueTeam, matchStatus, setMatchStatus, timer, startTimer, stopTimer, resetTimer, resetMatch, resetMatchOnly }}>{children}</Context.Provider>;
}

export function useMatchmaking() {
  const value = useContext(Context);
  if (!value) throw new Error('useMatchmaking 必须在 MatchmakingProvider 中使用');
  return value;
}
