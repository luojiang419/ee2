import { useEffect, useState } from 'react';
import api from '../api/axios';
import { User, Settings, LogOut, Camera, Clock, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function UserCenter() {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [newSignature, setNewSignature] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    setIsAdmin(localStorage.getItem('isAdmin') === 'true');
    fetchProfile();
  }, []);

  const fetchProfile = () => {
    const username = localStorage.getItem('username');
    const token = localStorage.getItem('token');
    
    if (!username || !token) {
        navigate('/login');
        return;
    }

    api.get('/user/profile', {
        params: { username, token }
    }).then(res => {
      if (res.data.success) {
        setProfile(res.data.user);
        setNewSignature(res.data.user.signature || '');
      } else {
        setError('加载个人资料失败');
      }
    }).catch(err => {
      console.error(err);
      setError(err.response?.data?.message || '加载个人资料失败');
      if (err.response && err.response.status === 401) {
        navigate('/login');
      }
    });
  };

  const handleLogout = () => {
    api.post('/logout').finally(() => {
      localStorage.removeItem('token');
      localStorage.removeItem('isAdmin');
      navigate('/login');
    });
  };

  const handleUpdateSignature = () => {
    const username = localStorage.getItem('username');
    const token = localStorage.getItem('token');
    if (!username || !token) return;

    api.post('/user/signature', { 
        username, 
        token, 
        signature: newSignature 
    }).then(() => {
      setIsEditing(false);
      fetchProfile();
    });
  };

  const handleAvatarUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const username = localStorage.getItem('username');
    const token = localStorage.getItem('token');
    if (!username || !token) return;

    const reader = new FileReader();
    reader.onloadend = () => {
      api.post('/user/avatar/update', { 
          username, 
          token, 
          avatar: reader.result 
      }).then(() => {
        fetchProfile();
      });
    };
    reader.readAsDataURL(file);
  };

  if (error) return (
    <div className="flex flex-col items-center justify-center h-64 text-red-400 gap-2">
      <p>{error}</p>
      <button onClick={fetchProfile} className="px-4 py-2 bg-slate-800 rounded hover:bg-slate-700 text-white text-sm">重试</button>
    </div>
  );

  if (!profile) return (
    <div className="flex items-center justify-center h-64 text-slate-500 gap-2">
      <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      加载个人资料...
    </div>
  );

  return (
    <div className="space-y-6">
       {/* Portal Title to Layout Header if possible, but here we just position absolute to top-left of main content area which aligns with header */}
       <div className="absolute top-6 left-8 z-50 pointer-events-none">
          <h1 className="text-xl font-bold text-white flex items-center gap-3 whitespace-nowrap pointer-events-auto bg-slate-950/20 backdrop-blur-sm px-4 py-2 rounded-xl border border-white/5">
             <User className="w-5 h-5 text-blue-500" />
             指挥官资料
          </h1>
       </div>

       <header className="flex items-center justify-between border-b border-slate-800/60 pb-4">
        <div>
          <p className="text-slate-400 mt-1 ml-1">管理账户与查看统计</p>
        </div>
        <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg border border-red-500/20 transition-all text-sm font-medium">
          <LogOut className="w-4 h-4" /> 退出登录
        </button>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Identity Card */}
        <div className="lg:col-span-1">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl relative group">
            <div className="h-32 bg-gradient-to-b from-blue-600/20 to-slate-900/50 relative">
               <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20"></div>
            </div>
            
            <div className="px-6 pb-6 relative -mt-16 text-center">
              <div className="relative inline-block mb-4">
                 <img 
                    src={profile.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(profile.username)}&background=random&size=150`} 
                    className="w-32 h-32 rounded-2xl border-4 border-slate-900 object-cover bg-slate-800 shadow-2xl"
                    onError={(e) => { e.target.onerror = null; e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(profile.username)}&background=random&size=150` }}
                 />
                 <label className="absolute -bottom-2 -right-2 bg-blue-600 hover:bg-blue-500 p-2.5 rounded-xl cursor-pointer transition-all shadow-lg border-4 border-slate-900 group-hover:scale-110">
                   <Camera className="w-4 h-4 text-white" />
                   <input type="file" className="hidden" accept="image/*" onChange={handleAvatarUpload} />
                 </label>
              </div>

              <h2 className="text-2xl font-bold text-white mb-1 flex items-center justify-center gap-2">
                {profile.username}
                {isAdmin && (
                  <span className="bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" /> Admin
                  </span>
                )}
              </h2>
              <div className="text-slate-400 text-sm h-8 flex items-center justify-center">
                 {isEditing ? (
                   <div className="flex gap-2 items-center animate-in fade-in slide-in-from-bottom-1">
                     <input 
                       value={newSignature} 
                       onChange={e => setNewSignature(e.target.value)}
                       className="bg-slate-950 border border-blue-500/50 rounded px-2 py-1 text-center text-xs w-40 focus:outline-none focus:ring-1 focus:ring-blue-500 text-white"
                       autoFocus
                       placeholder="输入签名..."
                     />
                     <button onClick={handleUpdateSignature} className="text-blue-400 text-xs font-bold hover:text-blue-300 px-2 py-1 bg-blue-500/10 rounded border border-blue-500/20">保存</button>
                   </div>
                 ) : (
                   <div onClick={() => setIsEditing(true)} className="cursor-pointer hover:text-blue-400 flex items-center gap-2 group/sig transition-colors px-3 py-1 rounded-full hover:bg-slate-800/50">
                     <span className="italic">{profile.signature || '未设置签名'}</span>
                     <Settings className="w-3 h-3 opacity-0 group-hover/sig:opacity-100 transition-opacity" />
                   </div>
                 )}
              </div>
              
              <div className="mt-6 pt-6 border-t border-slate-800/50 grid grid-cols-2 gap-4">
                 <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-800">
                    <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">ID</div>
                    <div className="font-mono text-slate-300">#{profile.id}</div>
                 </div>
                 <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-800">
                    <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">加入时间</div>
                    <div className="font-mono text-slate-300 text-xs mt-1">{profile.register_time ? new Date(Number(profile.register_time)).toLocaleDateString() : '-'}</div>
                 </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Stats & Details */}
        <div className="lg:col-span-2 space-y-6">
           {/* Main Stats Grid */}
           <div className="grid grid-cols-3 gap-4">
              <div className="bg-gradient-to-br from-slate-900 to-slate-900/50 border border-slate-800 p-6 rounded-2xl flex flex-col items-center justify-center hover:border-blue-500/30 transition-colors group">
                 <div className="w-12 h-12 rounded-full bg-blue-500/10 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform duration-300">
                    <span className="text-2xl">⚡</span>
                 </div>
                 <div className="text-3xl font-black text-white mb-1 tracking-tight">{profile.combat_power}</div>
                 <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">战力</div>
              </div>
              
              <div className="bg-gradient-to-br from-slate-900 to-slate-900/50 border border-slate-800 p-6 rounded-2xl flex flex-col items-center justify-center hover:border-yellow-500/30 transition-colors group">
                 <div className="w-12 h-12 rounded-full bg-yellow-500/10 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform duration-300">
                    <span className="text-2xl">👑</span>
                 </div>
                 <div className="text-3xl font-black text-yellow-500 mb-1 tracking-tight">{profile.rank_tier}</div>
                 <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">段位</div>
              </div>

              <div className="bg-gradient-to-br from-slate-900 to-slate-900/50 border border-slate-800 p-6 rounded-2xl flex flex-col items-center justify-center hover:border-green-500/30 transition-colors group">
                 <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform duration-300">
                    <span className="text-2xl">🏆</span>
                 </div>
                 <div className="text-3xl font-black text-green-500 mb-1 tracking-tight">{profile.rank_wins}</div>
                 <div className="text-xs font-bold text-slate-500 uppercase tracking-widest">胜场</div>
              </div>
           </div>

           {/* Recent Activity Placeholder */}
           <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 min-h-[200px]">
              <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                 <Clock className="w-5 h-5 text-slate-500" />
                 近期活动
              </h3>
              
              <div className="flex flex-col items-center justify-center py-10 text-slate-600 gap-3 border-2 border-dashed border-slate-800/50 rounded-xl">
                 <div className="p-3 bg-slate-800/50 rounded-full">
                    <LogOut className="w-6 h-6 text-slate-500 opacity-50" />
                 </div>
                 <p className="text-sm">暂无近期活动记录</p>
              </div>
           </div>
        </div>
      </div>
    </div>
  );
}
