import { ArrowRight, CircleCheck, Clock3, CircleHelp } from 'lucide-react';
import { pointsDisplay } from './matchPointsModel';
import './MatchPoints.css';

export default function MatchPoints({ match, compact = false }) {
  const display = pointsDisplay(match);
  const Icon = display.hasDelta ? CircleCheck : display.tone === 'pending' ? Clock3 : CircleHelp;
  return <section className={`match-points ${display.tone} ${compact ? 'compact' : 'expanded'}`} aria-label="本局积分结算">
    <div className="points-main"><div className="points-caption"><span>本局积分</span><span className="points-scope">{display.scope}</span></div><strong className="points-delta">{display.text}{display.hasDelta && <small>分</small>}</strong></div>
    <div className="points-detail">{display.hasBalances && <div className="points-balances"><span>{!compact && <small>结算前</small>}<b>{match.points.before.toLocaleString('zh-CN')}</b></span><ArrowRight size={16} /><span>{!compact && <small>结算后</small>}<b>{match.points.after.toLocaleString('zh-CN')}</b></span></div>}<span className="points-reason"><Icon size={13} />{display.reason}</span></div>
  </section>;
}
