import { useEffect, useRef, useState } from 'react';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
}

const ATMOSPHERES = {
  stone: 'embers', copper: 'embers', bronze: 'dust', iron: 'dust', dark: 'mist',
  medieval: 'mist', renaissance: 'embers', imperial: 'mist', enlightenment: 'dust',
  industrial: 'steam', modern: 'steam', atomic: 'mist', digital: 'signal',
  genetic: 'signal', synthetic: 'signal'
};

export default function WarAtmosphere({ theme, enabled }) {
  const plane = useRef(null);
  const [visible, setVisible] = useState(() => !document.hidden);
  const running = enabled && visible && Boolean(theme.image);
  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    const node = plane.current;
    const pointer = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 901px)');
    if (!running || !pointer.matches) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const move = event => {
      if (!pointer.matches) { x = 0; y = 0; }
      else { x = (event.clientX / window.innerWidth - 0.5) * 12; y = (event.clientY / window.innerHeight - 0.5) * 8; }
      if (!frame) frame = requestAnimationFrame(() => {
        node?.style.setProperty('--drift-x', `${x.toFixed(2)}px`);
        node?.style.setProperty('--drift-y', `${y.toFixed(2)}px`);
        frame = 0;
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
      node?.style.setProperty('--drift-x', '0px');
      node?.style.setProperty('--drift-y', '0px');
    };
  }, [running]);
  const atmosphere = ATMOSPHERES[theme.slug] || 'dust';
  return <div className="war-backdrop" aria-hidden="true" data-running={running ? 'true' : 'false'} data-atmosphere={atmosphere}>
    <div className={`war-backdrop-fallback bg-gradient-to-br ${theme.bg}`} />
    {theme.image ? <div className="war-camera-plane" ref={plane}>
      <img key={theme.image} className="war-background-image" src={theme.image} alt="" onError={event => { event.currentTarget.style.opacity = '0'; }} />
    </div> : <div className="war-classic-texture" style={{ backgroundImage: theme.bgTexture }} />}
    {theme.image && <div className="war-atmosphere">
      <div className="war-haze war-haze-near" /><div className="war-haze war-haze-far" />
      <div className="war-motes">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--mote-x': `${(i * 37 + 9) % 100}%`, '--mote-y': `${(i * 23 + 13) % 95}%`, '--mote-size': `${i % 3 + 1}px`, '--mote-delay': `${-i * 2.7}s`, '--mote-duration': `${16 + i % 7 * 3}s` }} />)}</div>
    </div>}
    <div className="war-backdrop-shade" />
  </div>;
}
