import { useEffect, useState, useRef, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import api from '../api/axios';
import { Users, Shuffle, Swords, Shield, AlertCircle, Plus, Timer, Trophy, Search } from 'lucide-react';
import clsx from 'clsx';
import { DndContext, closestCenter, DragOverlay, useDroppable, useDraggable, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { useMatchmaking } from '../contexts/MatchmakingContext';
import PinyinMatch from 'pinyin-match';

// Tier order configuration (S级 is highest, comes first)
const TIER_ORDER = ['S级', 'A级', 'A-', 'B级', 'B-', 'C级', 'C-', 'D级', '定级中', '候场区'];

// Helper function to get initials from username
const getInitials = (username) => {
  if (!username) return '??';
  // Remove spaces and get first 2 characters
  const cleaned = username.trim().replace(/\s+/g, '');
  if (cleaned.length >= 2) {
    return cleaned.substring(0, 2).toUpperCase();
  }
  return cleaned.padEnd(2, '?').toUpperCase();
};

// Helper function to get a consistent color based on username
const getAvatarColor = (username) => {
  const colors = [
    'from-red-500 to-red-600',
    'from-orange-500 to-orange-600',
    'from-amber-500 to-amber-600',
    'from-yellow-500 to-yellow-600',
    'from-lime-500 to-lime-600',
    'from-green-500 to-green-600',
    'from-emerald-500 to-emerald-600',
    'from-teal-500 to-teal-600',
    'from-cyan-500 to-cyan-600',
    'from-sky-500 to-sky-600',
    'from-blue-500 to-blue-600',
    'from-indigo-500 to-indigo-600',
    'from-violet-500 to-violet-600',
    'from-purple-500 to-purple-600',
    'from-fuchsia-500 to-fuchsia-600',
    'from-pink-500 to-pink-600',
    'from-rose-500 to-rose-600',
  ];
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
};

// User Avatar Component
const UserAvatar = ({ user, className }) => {
  const hasAvatar = user.avatar && user.avatar.trim() !== '';
  const initials = getInitials(user.username);
  const gradient = getAvatarColor(user.username);

  // Extract size from className for font sizing
  const getFontSize = () => {
    if (className.includes('w-5')) return 'text-[10px]';
    if (className.includes('w-8')) return 'text-[12px]';
    if (className.includes('w-9')) return 'text-[14px]';
    if (className.includes('w-10')) return 'text-[16px]';
    return 'text-[12px]';
  };

  return (
    <div className={`relative ${className}`}>
      {/* Image if available */}
      {hasAvatar ? (
        <img
          src={user.avatar}
          className="w-full h-full rounded object-cover"
          alt={user.username}
          onError={(e) => {
            e.target.onerror = null;
            e.target.style.display = 'none';
            // Show fallback div
            const fallback = e.target.parentElement.querySelector('.avatar-fallback');
            if (fallback) fallback.style.display = 'flex';
          }}
        />
      ) : null}

      {/* Fallback with initials */}
      <div
        className={`avatar-fallback absolute inset-0 rounded bg-gradient-to-br ${gradient} flex items-center justify-center font-bold text-white ${getFontSize()} ${!hasAvatar ? 'flex' : 'hidden'}`}
      >
        {initials}
      </div>
    </div>
  );
};

// Helper function to get user rank label (e.g., "A1", "B2")
const getUserRankLabel = (user, allUsers) => {
  const tier = getUserTierName(user);
  if (tier === '候场区') return '-';

  // Get all users in the same tier
  const tierUsers = allUsers[tier] || [];

  // Find user's rank in tier (1-based index)
  const rankIndex = tierUsers.findIndex(u => u.id === user.id) + 1;

  // Shorten tier name for label
  const shortTier = tier.replace('级', '');

  // Format: tier + rank (e.g., "A1", "B2")
  return `${shortTier}${rankIndex}`;
};

// Helper function to get user tier name
const getUserTierName = (user) => {
  if (!(Number(user.combat_power) > 0)) return '候场区';
  let tier = user.rank_tier || '候场区';

  // Map simple tier names to display names
  const tierMapping = {
    'S': 'S级',
    'A': 'A级',
    'A-级': 'A-',
    'B': 'B级',
    'B-级': 'B-',
    'C': 'C级',
    'C-级': 'C-',
    'D': 'D级'
  };

  if (tierMapping[tier]) {
    tier = tierMapping[tier];
  }

  return tier;
};

// Helper function to group and sort users by tier
const groupUsersByTier = (users, tierOrder) => {
  const grouped = {};

  users.forEach(user => {
    const tier = getUserTierName(user);
    if (!grouped[tier]) {
      grouped[tier] = [];
    }
    grouped[tier].push(user);
  });

  // Sort each tier by combat power (descending)
  Object.keys(grouped).forEach(tier => {
    grouped[tier].sort((a, b) => (b.combat_power || 0) - (a.combat_power || 0));
  });

  // Sort tiers by order
  const sortedTiers = Object.keys(grouped).sort((a, b) => {
    const indexA = tierOrder.indexOf(a);
    const indexB = tierOrder.indexOf(b);

    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.localeCompare(b);
  });

  return { grouped, sortedTiers };
};

// Draggable User Component
const DraggableUser = ({ user, onClick, tier, index, theme, userStats }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `player-${user.id}`,
    data: { user, tier }
  });

  const isInLobby = false; // Will be determined by parent
  const stats = userStats?.[user.id] || { wins: 0, losses: 0 };

  const rankLabel = tier === '候场区' ? '-' : `${tier.replace('级', '')}${index + 1}`;

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        // Only trigger onClick if not dragging (sensor prevents this on actual drag)
        if (!isDragging && !isInLobby) {
          e.preventDefault();
          onClick && onClick(user);
        }
      }}
      className={clsx(
        "flex items-center gap-2 sm:gap-3 p-1.5 sm:p-2 rounded-lg border transition-all relative group",
        theme.cardBg,
        theme.cardBorder,
        theme.cardHoverBorder,
        "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-50 scale-95"
      )}
    >
      {/* Rank Badge */}
      <div className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 px-1 sm:px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black border bg-black/90 z-10 shadow-sm scale-90" style={{ color: 'rgba(156, 163, 175, 1)' }}>
        {rankLabel}
      </div>

      <UserAvatar user={user} className="w-7 h-7 sm:w-8 sm:h-8 rounded" />
      <div className="flex-1 min-w-0">
        <div className={clsx("text-[11px] sm:text-sm font-bold truncate", theme.text)}>{user.username}</div>
        <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px]">
          <span className="font-mono" style={{ color: 'rgba(96, 165, 250, 1)' }}>{user.combat_power || 0}</span>
          <span style={{ color: 'rgba(156, 163, 175, 1)' }}>•</span>
          <span className="text-green-400/90 font-semibold">{stats.wins}胜</span>
          <span className="text-red-400/90 font-semibold">{stats.losses}负</span>
        </div>
      </div>

      {/* Plus icon */}
      {!isInLobby && <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3" style={{ color: 'rgba(107, 114, 128, 1)' }} />}
    </div>
  );
};

// Droppable Team Zone Component
const TeamDropZone = ({ team, teamName, onDrop, children, gradientClass, borderClass, titleColor, theme }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: teamName,
    data: { team }
  });

  return (
    <div
      ref={setNodeRef}
      data-team={teamName}
      className={clsx(
        "war-team-zone bg-gradient-to-br border rounded-2xl p-4 flex flex-col transition-all",
        theme.cardBg,
        theme.cardBorder,
        isOver && "scale-[1.02] shadow-2xl"
      )}
    >
      {children}
    </div>
  );
};

// Draggable Team Member Component
const DraggableTeamMember = ({ user, teamPrefix, allUsers, onRemove, theme, userStats }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${teamPrefix}-${user.id}`,
    data: { user }
  });

  const stats = userStats?.[user.id] || { wins: 0, losses: 0 };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={clsx(
        "p-1.5 sm:p-2 rounded-lg flex flex-col gap-1 sm:gap-1.5 border cursor-move transition-all",
        teamPrefix === 'red-team' ? "bg-black/50 border-red-900/20 hover:border-red-500/50" : "bg-black/50 border-blue-900/20 hover:border-blue-500/50",
        isDragging && "opacity-50 scale-95"
      )}
    >
      <div className="flex items-center gap-2 sm:gap-3">
        <UserAvatar user={user} className="w-7 h-7 sm:w-8 sm:h-8 rounded" />
        <div className="flex-1 min-w-0">
          <div className={clsx("font-bold text-[11px] sm:text-sm truncate", theme.text)}>{user.username}</div>
        </div>
        <div className="font-mono font-bold text-[10px] sm:text-xs" style={{ color: 'rgba(96, 165, 250, 1)' }}>战力: {user.combat_power || 0}</div>
        <div className="font-mono font-bold text-purple-400 text-[9px] sm:text-xs px-1 sm:px-1.5 py-0.5 bg-purple-500/10 rounded border border-purple-500/20">
          {getUserRankLabel(user, allUsers)}
        </div>
      </div>
      <div className="flex items-center justify-end gap-1.5 sm:gap-2 text-[9px] sm:text-[10px]">
        <span className="text-green-400/90 font-semibold">{stats.wins}胜</span>
        <span className="text-red-400/90 font-semibold">{stats.losses}负</span>
      </div>
    </div>
  );
};

export default function Matchmaking() {
  const { theme } = useOutletContext();

  // 从 Context 获取持久化状态
  const {
    lobbyUsers,
    setLobbyUsers,
    redTeam,
    setRedTeam,
    blueTeam,
    setBlueTeam,
    matchStatus,
    setMatchStatus,
    timer,
    startTimer,
    stopTimer,
    resetTimer,
    resetMatch,
    resetMatchOnly,
  } = useMatchmaking();
  const [allUsers, setAllUsers] = useState({}); // Grouped by tier
  const [userStats, setUserStats] = useState({}); // User win/loss stats
  const [tiersConfig, setTiersConfig] = useState([]); // Store tiers configuration
  
  
  
  const [loading, setLoading] = useState(false);
  const [activeId, setActiveId] = useState(null);

  // Match State
   // idle, playing, ended
  
  
  const [showResultModal, setShowResultModal] = useState(false);

  // Mobile UI State
  const [showPlayerPool, setShowPlayerPool] = useState(false);

  // Player search state
  const [playerSearchQuery, setPlayerSearchQuery] = useState('');

  // 在线用户状态
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [onlineCount, setOnlineCount] = useState(0);

  // 获取在线用户并自动同步到准备大厅
  // 获取在线用户列表（显示在玩家池顶部）
  const fetchOnlineUsers = useCallback(async () => {
    try {
      const res = await api.get('/user/online/list');
      const users = Array.isArray(res.data) ? res.data : [];
      const identifiedUsers = users.filter(user => Number.isSafeInteger(user.id));
      setOnlineUsers(identifiedUsers);
      setOnlineCount(identifiedUsers.length);
    } catch {}
  }, []);

  // Configure sensors to distinguish click from drag
  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 10, // Require 10px movement to start drag
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 250,
        tolerance: 5,
      },
    })
  );

  useEffect(() => {
    fetchAllUsers();
    fetchOnlineUsers();
    // 每10秒刷新玩家池
    const interval = setInterval(fetchAllUsers, 10000);
    // 每30秒刷新在线用户（与心跳间隔一致）
    const onlineInterval = setInterval(fetchOnlineUsers, 30000);
    return () => {
      clearInterval(interval);
      clearInterval(onlineInterval);
    };
  }, [fetchOnlineUsers]);

  // Default tiers as fallback (matching remote server ranges)
  const defaultTiers = [
    { name: 'S级', color: 'text-red-500', bg: 'bg-red-900/10', border: 'border-red-500/20', order_index: 0, range: '3000-10000' },
    { name: 'A级', color: 'text-purple-400', bg: 'bg-purple-900/10', border: 'border-purple-500/20', order_index: 1, range: '2500-2999' },
    { name: 'A-', color: 'text-purple-300', bg: 'bg-purple-900/10', border: 'border-purple-400/20', order_index: 2, range: '2000-2499' },
    { name: 'B级', color: 'text-blue-400', bg: 'bg-blue-900/10', border: 'border-blue-500/20', order_index: 3, range: '1500-1999' },
    { name: 'B-', color: 'text-blue-300', bg: 'bg-blue-900/10', border: 'border-blue-400/20', order_index: 4, range: '1200-1499' },
    { name: 'C级', color: 'text-green-400', bg: 'bg-green-900/10', border: 'border-green-500/20', order_index: 5, range: '600-1199' },
    { name: 'C-', color: 'text-green-300', bg: 'bg-green-900/10', border: 'border-green-400/20', order_index: 6, range: '300-599' },
    { name: 'D级', color: 'text-yellow-400', bg: 'bg-yellow-900/10', border: 'border-yellow-500/20', order_index: 7, range: '0-299' },
    { name: '定级中', color: 'text-orange-400', bg: 'bg-orange-900/10', border: 'border-orange-500/20', order_index: 998, range: '0-0' },
    { name: '候场区', color: 'text-slate-400', bg: 'bg-slate-900/40', border: 'border-slate-800', order_index: 999, range: '0-0' }
  ];

  const fetchAllUsers = () => {
    // We need all users, grouped by tier.
    // We can reuse /admin/users which returns { users: [] }
    // or /api/tiers to get tier order
    Promise.all([
        api.get('/tiers').catch(() => ({ data: { tiers: defaultTiers } })),
        api.get('/admin/users'),
        api.get('/admin/history')
    ]).then(([tiersRes, usersRes, historyRes]) => {
        let tiers = tiersRes.data.tiers || [];
        // Use default tiers if API returns empty
        if (!tiers || tiers.length === 0) {
          tiers = defaultTiers;
        }
        const users = usersRes.data.users || [];
        const matches = historyRes.data.matches || [];

        setTiersConfig(tiers);

        // Calculate win/loss stats for each user from match history
        const stats = {};
        matches.forEach(match => {
          const team1Players = match.teams?.team1 || [];
          const team2Players = match.teams?.team2 || [];
          const isTeam1Win = match.winner === 'team1';

          team1Players.forEach(player => {
            const pid = player.id;
            if (!stats[pid]) stats[pid] = { wins: 0, losses: 0 };
            if (isTeam1Win) stats[pid].wins++;
            else stats[pid].losses++;
          });

          team2Players.forEach(player => {
            const pid = player.id;
            if (!stats[pid]) stats[pid] = { wins: 0, losses: 0 };
            if (!isTeam1Win) stats[pid].wins++;
            else stats[pid].losses++;
          });
        });

        setUserStats(stats);

        // Group users by tier
        const grouped = {};
        // Initialize with tier names
        tiers.forEach(t => grouped[t.name] = []);
        if (!grouped['候场区']) grouped['候场区'] = [];

        users.forEach(u => {
            // Use rank_tier from database directly
            let tier = getUserTierName(u);

            // If tier doesn't exist in grouped, add to 候场区
            if (!grouped[tier]) {
              tier = '候场区';
            }

            if (!grouped[tier]) grouped[tier] = [];
            grouped[tier].push(u);
        });

        // Sort each group by combat_power (Descending: High -> Low)
        Object.keys(grouped).forEach(key => {
            grouped[key].sort((a, b) => {
                const powerA = Number(a.combat_power) || 0;
                const powerB = Number(b.combat_power) || 0;
                return powerB - powerA;
            });
        });

        setAllUsers(grouped);
    }).catch(console.error);
  };

  const addToLobby = (user) => {
    if (lobbyUsers.find(u => u.id === user.id)) return;
    setLobbyUsers(prev => [...prev, user]);
  };

  const removeFromLobby = (userId) => {
    setLobbyUsers(prev => prev.filter(u => u.id !== userId));
    // Also remove from teams if present
    setRedTeam(prev => prev.filter(u => u.id !== userId));
    setBlueTeam(prev => prev.filter(u => u.id !== userId));
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    setActiveId(null);

    if (!over) return;

    const activeIdStr = active.id.toString();

    // Handle player pool drag
    if (activeIdStr.startsWith('player-')) {
      const userId = parseInt(activeIdStr.replace('player-', ''));
      const user = Object.values(allUsers).flat().find(u => u.id === userId);

      if (!user) return;

      // Add to lobby first
      addToLobby(user);

      // Check which team was dropped on
      if (over.id.toString() === 'red-team') {
        setRedTeam(prev => {
          if (!prev.find(u => u.id === userId)) {
            return [...prev, user];
          }
          return prev;
        });
      } else if (over.id.toString() === 'blue-team') {
        setBlueTeam(prev => {
          if (!prev.find(u => u.id === userId)) {
            return [...prev, user];
          }
          return prev;
        });
      }
    }
    // Handle team member drag (red-team-X or blue-team-X)
    else if (activeIdStr.startsWith('red-team-') || activeIdStr.startsWith('blue-team-')) {
      const userId = parseInt(activeIdStr.split('-').pop());
      const sourceTeam = activeIdStr.startsWith('red-team-') ? 'red' : 'blue';

      // Find the user
      const user = sourceTeam === 'red'
        ? redTeam.find(u => u.id === userId)
        : blueTeam.find(u => u.id === userId);

      if (!user) return;

      // Remove from source team
      if (sourceTeam === 'red') {
        setRedTeam(prev => prev.filter(u => u.id !== userId));
      } else {
        setBlueTeam(prev => prev.filter(u => u.id !== userId));
      }

      // Add to target team
      if (over.id.toString() === 'red-team') {
        setRedTeam(prev => [...prev, user]);
      } else if (over.id.toString() === 'blue-team') {
        setBlueTeam(prev => [...prev, user]);
      }
    }
  };

  const autoBalance = () => {
    if (lobbyUsers.length === 0) return;

    setLoading(true);

    setTimeout(() => {
      // Step 1: Sort by combat power descending (highest first)
      let pool = [...lobbyUsers].sort((a, b) => (b.combat_power || 0) - (a.combat_power || 0));

      // Step 2: Shuffle to create randomness while keeping sorted order in batches
      // This maintains better balance than pure random
      if (pool.length > 4) {
        // Group into tiers (high, medium, low) and shuffle within tiers
        const highTier = pool.slice(0, Math.ceil(pool.length / 3));
        const midTier = pool.slice(Math.ceil(pool.length / 3), Math.ceil(2 * pool.length / 3));
        const lowTier = pool.slice(Math.ceil(2 * pool.length / 3));

        // Shuffle each tier
        const shuffle = (arr) => {
          for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
          }
          return arr;
        };

        pool = [...shuffle(highTier), ...shuffle(midTier), ...shuffle(lowTier)];
      } else {
        // For small pools, just shuffle normally
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
      }

      const red = [];
      const blue = [];
      let redPower = 0;
      let bluePower = 0;

      // Step 3: Greedy partition - assign each player to team with lower total power
      pool.forEach(user => {
        const userPower = user.combat_power || 0;
        if (redPower <= bluePower) {
          red.push(user);
          redPower += userPower;
        } else {
          blue.push(user);
          bluePower += userPower;
        }
      });

      // Step 4: Local optimization - try swapping players to reduce difference
      let improved = true;
      let iterations = 0;
      const maxIterations = 100; // Prevent infinite loop

      while (improved && iterations < maxIterations) {
        improved = false;
        iterations++;

        // Calculate current difference
        let currentDiff = Math.abs(redPower - bluePower);

        // Try swapping each pair of players
        for (let i = 0; i < red.length; i++) {
          for (let j = 0; j < blue.length; j++) {
            const redPlayer = red[i];
            const bluePlayer = blue[j];
            const redPlayerPower = redPlayer.combat_power || 0;
            const bluePlayerPower = bluePlayer.combat_power || 0;

            // Calculate new powers if we swap
            const newRedPower = redPower - redPlayerPower + bluePlayerPower;
            const newBluePower = bluePower - bluePlayerPower + redPlayerPower;
            const newDiff = Math.abs(newRedPower - newBluePower);

            // If swap improves balance, do it
            if (newDiff < currentDiff) {
              // Swap players
              red[i] = bluePlayer;
              blue[j] = redPlayer;
              redPower = newRedPower;
              bluePower = newBluePower;
              currentDiff = newDiff;
              improved = true;
            }
          }

          // If we found an improvement, restart the search
          if (improved) break;
        }
      }

      setRedTeam(red);
      setBlueTeam(blue);
      setLoading(false);
    }, 500);
  };

  const startMatch = () => {
    if (redTeam.length === 0 || blueTeam.length === 0) return;
    setMatchStatus('playing');
    resetTimer();
    startTimer();
  };

  const endMatch = () => {
    stopTimer();
    setMatchStatus('ended');
    setShowResultModal(true);
  };

  const submitResult = (winner) => {
    setLoading(true);
    api.post('/match/record', {
        winner,
        redTeam,
        blueTeam,
        duration: timer
    }).then(() => {
        setLoading(false);
        setShowResultModal(false);
        // 只重置比赛状态，保留玩家数据以便继续下一局
        resetMatchOnly();
        fetchAllUsers();
    }).catch(err => {
          console.error(err);
          setLoading(false);
          alert('保存战绩失败');
      });
  };

  const formatTime = (seconds) => {
      const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
      const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
      const s = (seconds % 60).toString().padStart(2, '0');
      return `${h}:${m}:${s}`;
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      onDragStart={(event) => setActiveId(event.active.id)}
    >
      <div className="h-full flex flex-col gap-2 sm:gap-3 lg:gap-4 pb-2 overflow-hidden">
        {/* Mobile Toggle Button */}
        <button
          onClick={() => setShowPlayerPool(!showPlayerPool)}
          className={clsx(
            "lg:hidden flex items-center justify-center gap-2 border px-4 py-2 rounded-xl font-bold transition-all",
            theme.buttonBg, theme.buttonHover, "text-white"
          )}
        >
          <Users className="w-4 h-4" />
          {showPlayerPool ? '隐藏玩家池' : '显示玩家池'}
        </button>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col lg:flex-row gap-3 sm:gap-4 lg:gap-6 overflow-hidden min-h-0">
        {/* Left: Player Pool - Always visible on desktop, toggleable on mobile */}
        <div className={clsx(
          "war-tactical-panel bg-gradient-to-br border rounded-xl flex flex-col flex-shrink-0",
          theme.cardBg,
          theme.cardBorder,
          // On mobile: show when toggle is on, full width with max height
          showPlayerPool ? "w-full max-h-[50vh] sm:max-h-[60vh]" : "hidden",
          // On desktop: always show, fixed width, full height
          "lg:w-64 lg:block lg:h-auto"
        )}>
            <div className={clsx(
              "p-2 sm:p-3 lg:p-4 border-b flex-shrink-0",
              theme.cardBorder
            )} style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}>
                <h3 className={clsx("font-bold flex items-center gap-1.5 sm:gap-2 text-sm sm:text-base", theme.text)}>
                    <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> 玩家池
                </h3>
                {/* Player Search Box */}
                <div className="mt-2 relative">
                  <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                  <input
                    type="text"
                    placeholder="搜索玩家..."
                    value={playerSearchQuery}
                    onChange={(e) => setPlayerSearchQuery(e.target.value)}
                    className={clsx(
                      "w-full pl-7 pr-2 py-1.5 text-xs rounded-lg border bg-black/30 focus:outline-none focus:ring-1",
                      theme.cardBorder,
                      theme.text,
                      "placeholder-gray-500 focus:ring-blue-500/50"
                    )}
                  />
                </div>
            </div>
            <div className="overflow-y-auto overflow-x-hidden p-1.5 sm:p-2 space-y-2 sm:space-y-3 lg:space-y-4" style={{ WebkitOverflowScrolling: 'touch', maxHeight: 'calc(100vh - 320px)' }}>
              {/* 在线用户栏 */}
              {onlineUsers.length > 0 && (
                <div className="mb-2 sm:mb-3">
                  {/* 标题 */}
                  <div className="flex items-center gap-1.5 mb-1.5 px-1">
                    <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse inline-block flex-shrink-0" />
                    <span className="text-[10px] sm:text-xs font-bold text-green-400 uppercase tracking-wider">在线 ({onlineCount})</span>
                    <span className="text-[9px] text-slate-500 normal-case ml-1">点击加入大厅</span>
                  </div>
                  {/* 在线玩家卡片列表，与玩家池卡片样式一致 */}
                  <div className="space-y-1 sm:space-y-1.5">
                    {onlineUsers.map(user => {
                      const inLobby = lobbyUsers.some(u => u.id === user.id);
                      const inTeam = redTeam.some(u => u.id === user.id) || blueTeam.some(u => u.id === user.id);
                      const stats = userStats?.[user.id] || { wins: 0, losses: 0 };
                      const tier = getUserTierName(user);
                      const shortTier = tier.replace('级', '');
                      return (
                        <button
                          type="button"
                          key={user.id}
                          onClick={() => {
                            if (matchStatus !== 'idle') return;
                            if (inLobby || inTeam) removeFromLobby(user.id);
                            else addToLobby(user);
                          }}
                          disabled={matchStatus !== 'idle'}
                          aria-pressed={inLobby || inTeam}
                          className={clsx(
                            "w-full text-left flex items-center gap-2 sm:gap-3 p-1.5 sm:p-2 rounded-lg border transition-all relative group disabled:cursor-not-allowed disabled:opacity-50",
                            theme.cardBg,
                            theme.cardBorder,
                            theme.cardHoverBorder,
                            (inLobby || inTeam) ? "border-green-500/60 cursor-pointer" : "cursor-pointer hover:border-green-500/50"
                          )}
                        >
                          {/* 段位标签（右上角）*/}
                          <div className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 px-1 sm:px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black border bg-black/90 z-10 shadow-sm scale-90" style={{ color: 'rgba(156,163,175,1)' }}>
                            {shortTier}
                          </div>
                          {/* 头像（带在线绿点）*/}
                          <div className="relative flex-shrink-0">
                            <UserAvatar user={user} className="w-7 h-7 sm:w-8 sm:h-8 rounded" />
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-green-400 border border-slate-900 block" />
                          </div>
                          {/* 用户名 + 战力 + 胜负 */}
                          <div className="flex-1 min-w-0">
                            <div className={clsx("text-[11px] sm:text-sm font-bold truncate", theme.text)}>{user.username}</div>
                            <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px]">
                              <span className={user.launcher_status === '游戏中' ? 'text-red-400 font-semibold' : 'text-emerald-400 font-semibold'}>{user.launcher_status || '大厅'}</span>
                              <span style={{ color: 'rgba(156,163,175,1)' }}>•</span>
                              <span className="font-mono" style={{ color: 'rgba(96,165,250,1)' }}>{user.combat_power || 0}</span>
                              <span style={{ color: 'rgba(156,163,175,1)' }}>•</span>
                              <span className="text-green-400/90 font-semibold">{stats.wins}胜</span>
                              <span className="text-red-400/90 font-semibold">{stats.losses}负</span>
                            </div>
                          </div>
                          {/* 加入图标 */}
                          {!inLobby && !inTeam && <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3 flex-shrink-0" style={{ color: 'rgba(107,114,128,1)' }} />}
                          {inLobby && !inTeam && <span className="text-[8px] text-green-400 flex-shrink-0">已入厅</span>}
                          {inTeam && <span className="text-[8px] text-blue-400 flex-shrink-0">已分队</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-b" style={{ borderColor: 'rgba(71,85,105,0.3)' }} />
                </div>
              )}
                {Object.keys(allUsers)
                    .sort((a, b) => {
                        // Use TIER_ORDER to determine display order (S级 first, 候场区 last)
                        const indexA = TIER_ORDER.indexOf(a);
                        const indexB = TIER_ORDER.indexOf(b);

                        // If both tiers are in TIER_ORDER, sort by their indices
                        if (indexA !== -1 && indexB !== -1) {
                            return indexA - indexB;
                        }

                        // If only one is in TIER_ORDER, the one in TIER_ORDER comes first
                        if (indexA !== -1) return -1;
                        if (indexB !== -1) return 1;

                        // If neither is in TIER_ORDER, use localeCompare
                        return a.localeCompare(b);
                    })
                    .map(tier => {
                    // Filter users by search query (supports pinyin fuzzy search)
                    const filteredUsers = allUsers[tier].filter(user => {
                      if (!playerSearchQuery) return true;
                      const query = playerSearchQuery.toLowerCase();
                      // First try direct text match
                      if (user.username.toLowerCase().includes(query)) return true;
                      // Then try pinyin match
                      return PinyinMatch.match(user.username, playerSearchQuery);
                    });
                    if (filteredUsers.length === 0) return null;
                    return (
                        <div key={tier} className="space-y-1.5 sm:space-y-2 relative">
                            <div className="flex items-center gap-1.5 sm:gap-2 px-1.5 sm:px-2">
                                <span className={clsx("text-[10px] sm:text-xs font-bold uppercase tracking-wider", theme.textMuted)}>{tier}</span>
                                <div className={clsx("h-[1px] flex-1", theme.cardBorder.replace('border', 'bg').replace('/30', '/20'))}></div>
                            </div>
                            <div className="space-y-1">
                                {filteredUsers.map((user, index) => {
                                    const isInLobby = lobbyUsers.find(u => u.id === user.id);

                                    if (isInLobby) {
                                      // Show disabled version for users in lobby
                                      const rankLabel = tier === '候场区' ? '-' : `${tier.replace('级', '')}${index + 1}`;
                                      const stats = userStats?.[user.id] || { wins: 0, losses: 0 };
                                      return (
                                        <div
                                          key={user.id}
                                          className={clsx(
                                            "flex items-center gap-2 sm:gap-3 p-1.5 sm:p-2 rounded-lg border opacity-50 cursor-not-allowed relative group",
                                            theme.cardBg.replace('/90', '/50'),
                                            theme.cardBorder
                                          )}
                                        >
                                          <div className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 px-1 sm:px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black border bg-black/90 z-10 shadow-sm scale-90" style={{ color: 'rgba(156, 163, 175, 1)' }}>
                                            {rankLabel}
                                          </div>
                                          <UserAvatar user={user} className="w-7 h-7 sm:w-8 sm:h-8 rounded" />
                                          <div className="flex-1 min-w-0">
                                            <div className={clsx("text-[11px] sm:text-sm font-bold truncate", theme.text)}>{user.username}</div>
                                            <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px]">
                                              <span className="font-mono" style={{ color: 'rgba(96, 165, 250, 1)' }}>{user.combat_power || 0}</span>
                                              <span style={{ color: 'rgba(156, 163, 175, 1)' }}>•</span>
                                              <span className="text-green-400/90 font-semibold">{stats.wins}胜</span>
                                              <span className="text-red-400/90 font-semibold">{stats.losses}负</span>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    }

                                    // Show draggable version for users not in lobby
                                    return (
                                      <DraggableUser
                                        key={user.id}
                                        user={user}
                                        tier={tier}
                                        index={index}
                                        onClick={addToLobby}
                                        theme={theme}
                                        userStats={userStats}
                                      />
                                    );
                                })}
                            </div>
                            {/* Separator line between tiers */}
                            <div className="absolute -bottom-2 left-2 right-2 h-[1px] bg-slate-800/50" />
                        </div>
                    );
                })}
            </div>
        </div>

        {/* Right: Match Area */}
        <div className="flex-1 flex flex-col gap-3 sm:gap-4 overflow-y-auto pr-1 sm:pr-2">
            {/* Battle Teams */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 lg:gap-8 relative flex-1">
                {/* VS Badge */}
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 hidden lg:flex flex-col items-center pointer-events-none">
                    <div className={clsx("w-16 h-16 border-4 rounded-full flex items-center justify-center shadow-2xl", theme.cardBorder)} style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                        <span className="text-2xl font-black italic" style={{ color: 'rgba(71, 85, 105, 1)' }}>VS</span>
                    </div>
                </div>

                {/* Mobile VS Badge */}
                <div className="lg:hidden absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex items-center pointer-events-none">
                    <div className={clsx("w-10 h-10 border-2 rounded-full flex items-center justify-center shadow-xl", theme.cardBorder)} style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                        <span className="text-sm font-black italic" style={{ color: 'rgba(71, 85, 105, 1)' }}>VS</span>
                    </div>
                </div>

                {/* Red Team */}
                <TeamDropZone
                  team={redTeam}
                  teamName="red-team"
                  theme={theme}
                >
                    <div className="flex justify-between items-end mb-2 sm:mb-3 lg:mb-4 border-b border-red-900/30 pb-1.5 sm:pb-2">
                        <h2 className="text-base sm:text-lg lg:text-xl font-bold text-red-500 flex items-center gap-1.5 sm:gap-2">
                        <Shield className="w-4 h-4 sm:w-5 sm:h-5" /> 红方阵营
                        </h2>
                        <div className="text-right">
                        <div className={clsx("text-lg sm:text-xl lg:text-2xl font-mono font-bold", theme.text)}>
                            {redTeam.reduce((acc, u) => acc + (u.combat_power || 0), 0)}
                        </div>
                        </div>
                    </div>
                    <div className="space-y-2 sm:space-y-3">
                        {(() => {
                          const { grouped, sortedTiers } = groupUsersByTier(redTeam, TIER_ORDER);

                          return sortedTiers.map((tier, tierIndex) => {
                            const tierUsers = grouped[tier];
                            if (tierUsers.length === 0) return null;

                            return (
                              <div key={tier} className="relative">
                                {/* Tier Header */}
                                <div className="flex items-center gap-2 mb-2 px-1">
                                  <span className="text-xs font-bold text-red-400 uppercase tracking-wider">{tier}</span>
                                  <div className="flex-1 h-[1px] bg-gradient-to-r from-red-500/30 to-transparent"></div>
                                  <span className="text-[10px] text-slate-500">{tierUsers.length}人</span>
                                </div>

                                {/* Players in this tier */}
                                <div className="space-y-2">
                                  {tierUsers.map(u => (
                                    <DraggableTeamMember
                                      key={u.id}
                                      user={u}
                                      teamPrefix="red-team"
                                      allUsers={allUsers}
                                      theme={theme}
                                      userStats={userStats}
                                    />
                                  ))}
                                </div>

                                {/* Separator between tiers */}
                                {tierIndex < sortedTiers.length - 1 && (
                                  <div className="my-3 h-[1px] bg-gradient-to-r from-transparent via-red-500/20 to-transparent"></div>
                                )}
                              </div>
                            );
                          });
                        })()}
                    </div>
                </TeamDropZone>

                {/* Blue Team */}
                <TeamDropZone
                  team={blueTeam}
                  teamName="blue-team"
                  theme={theme}
                >
                    <div className="flex justify-between items-end mb-2 sm:mb-3 lg:mb-4 border-b border-blue-900/30 pb-1.5 sm:pb-2">
                        <h2 className="text-base sm:text-lg lg:text-xl font-bold text-blue-500 flex items-center gap-1.5 sm:gap-2">
                        <Shield className="w-4 h-4 sm:w-5 sm:h-5" /> 蓝方阵营
                        </h2>
                        <div className="text-right">
                        <div className={clsx("text-lg sm:text-xl lg:text-2xl font-mono font-bold", theme.text)}>
                            {blueTeam.reduce((acc, u) => acc + (u.combat_power || 0), 0)}
                        </div>
                        </div>
                    </div>
                    <div className="space-y-2 sm:space-y-3">
                        {(() => {
                          const { grouped, sortedTiers } = groupUsersByTier(blueTeam, TIER_ORDER);

                          return sortedTiers.map((tier, tierIndex) => {
                            const tierUsers = grouped[tier];
                            if (tierUsers.length === 0) return null;

                            return (
                              <div key={tier} className="relative">
                                {/* Tier Header */}
                                <div className="flex items-center gap-2 mb-2 px-1">
                                  <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">{tier}</span>
                                  <div className="flex-1 h-[1px] bg-gradient-to-r from-blue-500/30 to-transparent"></div>
                                  <span className="text-[10px] text-slate-500">{tierUsers.length}人</span>
                                </div>

                                {/* Players in this tier */}
                                <div className="space-y-2">
                                  {tierUsers.map(u => (
                                    <DraggableTeamMember
                                      key={u.id}
                                      user={u}
                                      teamPrefix="blue-team"
                                      allUsers={allUsers}
                                      theme={theme}
                                      userStats={userStats}
                                    />
                                  ))}
                                </div>

                                {/* Separator between tiers */}
                                {tierIndex < sortedTiers.length - 1 && (
                                  <div className="my-3 h-[1px] bg-gradient-to-r from-transparent via-blue-500/20 to-transparent"></div>
                                )}
                              </div>
                            );
                          });
                        })()}
                    </div>
                </TeamDropZone>
            </div>

            {/* Controls Bar (Timer & Buttons) */}
            <div className={clsx(
              "war-tactical-panel flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 lg:gap-8 py-2 sm:py-3 px-2 sm:px-4 rounded-xl border backdrop-blur-sm",
              theme.cardBg,
              theme.cardBorder
            )}>
                <div className="w-[60px] sm:w-[80px] lg:w-[100px]" />

                {/* Timer Display */}
                <div className="bg-black/60 border-2 border-slate-700 rounded-lg sm:rounded-xl px-4 sm:px-6 lg:px-8 py-2 sm:py-2.5 lg:py-3 flex items-center gap-2 sm:gap-3 lg:gap-4 shadow-inner min-w-[140px] sm:min-w-[200px] lg:min-w-[240px] justify-center">
                    <div className={clsx("w-2 h-2 sm:w-2.5 sm:h-2.5 lg:w-3 lg:h-3 rounded-full shadow-[0_0_10px_currentColor]", matchStatus === 'playing' ? "bg-red-500 animate-pulse text-red-500" : "bg-slate-600 text-slate-600")} />
                    <span className={clsx("font-mono text-xl sm:text-2xl lg:text-4xl font-black tracking-widest tabular-nums", theme.text)}>
                        {formatTime(timer)}
                    </span>
                </div>

                {matchStatus === 'idle' ? (
                   <button
                       onClick={autoBalance}
                       disabled={loading || lobbyUsers.length < 2}
                       className={clsx("disabled:opacity-50 text-white px-3 sm:px-4 lg:px-6 py-2 sm:py-2.5 lg:py-3 rounded-lg sm:rounded-xl font-bold flex items-center gap-1.5 sm:gap-2 transition-all border shadow-lg text-xs sm:text-sm", theme.buttonBg, theme.buttonHover)}
                   >
                       <Shuffle className={`w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-5 lg:h-5 ${loading ? "animate-spin" : ""}`} />
                       分组
                   </button>
                ) : matchStatus === 'playing' ? (
                   <button
                     onClick={endMatch}
                     className="bg-red-600 hover:bg-red-500 text-white px-3 sm:px-4 lg:px-8 py-2 sm:py-2.5 lg:py-3 rounded-lg sm:rounded-xl font-bold flex items-center gap-1.5 sm:gap-2 transition-all shadow-lg shadow-red-900/20 active:scale-95 text-xs sm:text-sm"
                   >
                     <Timer className="w-3.5 h-3.5 sm:w-4 sm:h-4 lg:w-5 lg:h-5" />
                     结束战斗
                   </button>
                ) : (
                   <button disabled className={clsx("px-3 sm:px-4 lg:px-8 py-2 sm:py-2.5 lg:py-3 rounded-lg sm:rounded-xl font-bold text-xs sm:text-sm", theme.cardBg, theme.textMuted)}>
                       战斗结束
                   </button>
                )}
            </div>

            {/* Lobby Area */}
            <div className={clsx(
              "war-tactical-panel rounded-xl border p-2 sm:p-3 lg:p-4 h-20 sm:h-24 lg:h-32 flex flex-col",
              theme.cardBg,
              theme.cardBorder
            )}>
                <h3 className={clsx("font-bold text-[11px] sm:text-xs lg:text-sm uppercase tracking-wider mb-1.5 sm:mb-2 flex items-center gap-1.5 sm:gap-2", theme.textMuted)}>
                    <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-4 lg:h-4" /> 准备大厅 ({lobbyUsers.length})
                    <span className="text-[9px] sm:text-[10px] normal-case ml-1 sm:ml-2" style={{ color: 'rgba(71, 85, 105, 1)' }}>点击头像移除</span>
                </h3>
                <div className="flex-1 overflow-y-auto">
                    <div className="flex flex-wrap gap-1.5 sm:gap-2">
                        {lobbyUsers.map(user => (
                            <div
                                key={user.id}
                                onClick={() => matchStatus === 'idle' && removeFromLobby(user.id)}
                                className={clsx(
                                  "px-2 sm:px-3 py-1 sm:py-1.5 rounded-full border flex items-center gap-1.5 sm:gap-2 hover:border-red-500/50 hover:bg-red-500/10 cursor-pointer transition-colors group",
                                  theme.cardBg,
                                  theme.cardBorder
                                )}
                            >
                                <UserAvatar user={user} className="w-4 h-4 sm:w-5 sm:h-5 rounded-full" />
                                <span className={clsx("text-[10px] sm:text-xs font-bold group-hover:text-red-300", theme.text)}>{user.username}</span>
                            </div>
                        ))}
                        {lobbyUsers.length === 0 && (
                            <div className="w-full h-full flex flex-col items-center justify-center text-[11px] sm:text-xs italic gap-1" style={{ color: 'rgba(71, 85, 105, 1)' }}>
                                <span>{!showPlayerPool ? '点击上方"显示玩家池"按钮选择玩家' : '请从玩家池选择玩家加入'}</span>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
      </div>

      {/* Drag Overlay - Shows dragged item following cursor */}
      <DragOverlay>
        {activeId ? (
          (() => {
            const activeIdStr = activeId.toString();

            // Player pool drag
            if (activeIdStr.startsWith('player-')) {
              const userId = parseInt(activeIdStr.replace('player-', ''));
              const user = Object.values(allUsers).flat().find(u => u.id === userId);
              const stats = userStats?.[userId] || { wins: 0, losses: 0 };
              if (user) {
                return (
                  <div className="bg-slate-800 border-2 border-blue-500 p-2 rounded-lg flex flex-col gap-1 shadow-2xl opacity-90">
                    <div className="flex items-center gap-3">
                      <UserAvatar user={user} className="w-8 h-8 rounded" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-slate-200 truncate">{user.username}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="font-mono text-blue-400">{user.combat_power || 0}</span>
                      <span style={{ color: 'rgba(156, 163, 175, 1)' }}>•</span>
                      <span className="text-green-400">{stats.wins}胜</span>
                      <span className="text-red-400">{stats.losses}负</span>
                    </div>
                  </div>
                );
              }
            }
            // Team member drag
            else if (activeIdStr.startsWith('red-team-') || activeIdStr.startsWith('blue-team-')) {
              const userId = parseInt(activeIdStr.split('-').pop());
              const team = activeIdStr.startsWith('red-team-') ? redTeam : blueTeam;
              const user = team.find(u => u.id === userId);
              const stats = userStats?.[userId] || { wins: 0, losses: 0 };
              if (user) {
                return (
                  <div className={clsx(
                    "bg-slate-950/90 border-2 p-2 rounded-lg flex flex-col gap-1 shadow-2xl opacity-90",
                    activeIdStr.startsWith('red-team-') ? "border-red-500" : "border-blue-500"
                  )}>
                    <div className="flex items-center gap-3">
                      <UserAvatar user={user} className="w-8 h-8 rounded" />
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-slate-200 text-sm">{user.username}</div>
                      </div>
                      <div className="font-mono font-bold text-purple-400 text-xs px-1.5 py-0.5 bg-purple-500/10 rounded border border-purple-500/20">
                        {getUserRankLabel(user, allUsers)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-mono text-blue-400">战力: {user.combat_power || 0}</span>
                      <div className="flex items-center gap-1">
                        <span className="text-green-400">{stats.wins}胜</span>
                        <span className="text-red-400">{stats.losses}负</span>
                      </div>
                    </div>
                  </div>
                );
              }
            }
            return null;
          })()
        ) : null}
      </DragOverlay>

      {/* Result Modal */}
      {showResultModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in">
              <div className="bg-slate-900 border border-slate-700 rounded-2xl p-8 max-w-3xl w-full shadow-2xl scale-100 animate-in zoom-in-95">
                  <h2 className="text-2xl font-bold text-white text-center mb-2">战斗结束</h2>
                  <p className="text-slate-400 text-center mb-6 font-mono text-xl">{formatTime(timer)}</p>

                  {/* 显示队伍信息 */}
                  <div className="grid grid-cols-2 gap-4 mb-6">
                      {/* 红方队伍 */}
                      <div className="bg-red-950/30 border-2 border-red-600 rounded-xl p-4">
                          <div className="flex items-center justify-center mb-3">
                              <Shield className="w-5 h-5 text-red-400 mr-2" />
                              <h3 className="text-lg font-bold text-red-400">红方队伍</h3>
                          </div>
                          <div className="space-y-2 max-h-48 overflow-y-auto">
                              {redTeam.map((user, idx) => (
                                  <div key={idx} className="flex items-center text-sm text-gray-200 bg-red-900/40 rounded px-3 py-2">
                                      <span className="w-6 text-red-400 font-bold">{idx + 1}.</span>
                                      <span className="flex-1 font-medium">{user.username}</span>
                                      <span className="text-xs text-gray-400 bg-red-950/50 px-2 py-1 rounded">{user.tier}</span>
                                  </div>
                              ))}
                              {redTeam.length === 0 && (
                                  <p className="text-gray-500 text-sm text-center py-4">暂无队员</p>
                              )}
                          </div>
                      </div>

                      {/* 蓝方队伍 */}
                      <div className="bg-blue-950/30 border-2 border-blue-600 rounded-xl p-4">
                          <div className="flex items-center justify-center mb-3">
                              <Shield className="w-5 h-5 text-blue-400 mr-2" />
                              <h3 className="text-lg font-bold text-blue-400">蓝方队伍</h3>
                          </div>
                          <div className="space-y-2 max-h-48 overflow-y-auto">
                              {blueTeam.map((user, idx) => (
                                  <div key={idx} className="flex items-center text-sm text-gray-200 bg-blue-900/40 rounded px-3 py-2">
                                      <span className="w-6 text-blue-400 font-bold">{idx + 1}.</span>
                                      <span className="flex-1 font-medium">{user.username}</span>
                                      <span className="text-xs text-gray-400 bg-blue-950/50 px-2 py-1 rounded">{user.tier}</span>
                                  </div>
                              ))}
                              {blueTeam.length === 0 && (
                                  <p className="text-gray-500 text-sm text-center py-4">暂无队员</p>
                              )}
                          </div>
                      </div>
                  </div>

                  {/* 选择按钮 */}
                  <div className="grid grid-cols-2 gap-4">
                      <button
                        onClick={() => submitResult('red')}
                        disabled={loading}
                        className="bg-red-950/50 hover:bg-red-900/50 border-2 border-red-600 rounded-xl p-6 flex flex-col items-center gap-3 transition-all group disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                          <Trophy className="w-12 h-12 text-red-600 group-hover:scale-110 transition-transform" />
                          <span className="text-xl font-bold text-red-500">{loading ? '提交中...' : '红方胜利'}</span>
                      </button>

                      <button
                        onClick={() => submitResult('blue')}
                        disabled={loading}
                        className="bg-blue-950/50 hover:bg-blue-900/50 border-2 border-blue-600 rounded-xl p-6 flex flex-col items-center gap-3 transition-all group disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                          <Trophy className="w-12 h-12 text-blue-600 group-hover:scale-110 transition-transform" />
                          <span className="text-xl font-bold text-blue-500">{loading ? '提交中...' : '蓝方胜利'}</span>
                      </button>
                  </div>
              </div>
          </div>
      )}
      </div>
    </DndContext>
  );
}
