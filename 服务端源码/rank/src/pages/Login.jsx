import { useState } from 'react';
import api from '../api/axios';
import { useNavigate, Link } from 'react-router-dom';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleLogin = (e) => {
    e.preventDefault();
    setError('');
    api.post('/login', { username, password }).then(res => {
      localStorage.setItem('token', res.data.token);
      localStorage.setItem('username', username);
      
      // 模拟管理员权限
      if (username === 'admin') {
        localStorage.setItem('isAdmin', 'true');
      } else {
        localStorage.removeItem('isAdmin');
      }

      navigate('/');
    }).catch(err => {
      console.error(err);
      setError(err.response?.data?.message || '登录失败，请检查用户名或密码');
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
      <form onSubmit={handleLogin} className="w-full max-w-sm bg-slate-900 p-8 rounded-2xl border border-slate-800 shadow-xl">
        <h2 className="text-2xl font-bold mb-6 text-center text-white">登录排行榜</h2>
        
        {error && (
          <div className="bg-red-500/10 border border-red-500/50 text-red-400 text-sm p-3 rounded-lg mb-4 text-center">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="block text-slate-400 text-xs mb-1 ml-1">用户名</label>
            <input 
              type="text" 
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-slate-400 text-xs mb-1 ml-1">密码</label>
            <input 
              type="password" 
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-blue-500 transition-colors"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>
        </div>

        <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-lg mt-8 transition-all transform active:scale-95">
          登录
        </button>
        
        <div className="mt-6 text-center text-sm text-slate-500">
          还没有账号? <Link to="/register" className="text-blue-400 hover:text-blue-300 font-medium">立即注册</Link>
        </div>
      </form>
    </div>
  );
}
