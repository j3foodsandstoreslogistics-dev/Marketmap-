import React, { useState, useEffect, createContext, useContext, forwardRef, useImperativeHandle } from 'react';
import { 
  motion, 
  AnimatePresence
} from 'motion/react';
import { 
  MapPin, 
  Shield, 
  LogOut, 
  Clock, 
  ShoppingCart, 
  Menu, 
  X, 
  AlertCircle,
  LayoutDashboard,
  Users,
  Settings,
  Zap,
  Map as MapIcon,
  Navigation,
  Lock,
  ChevronRight,
  Sun,
  Moon,
  Monitor,
  Bell,
  CheckCircle
} from 'lucide-react';
import { 
  cn 
} from '@/src/lib/utils';
import { 
  supabase,
  signInEmail,
  signUpEmail,
  signIn,
  logOut,
  signInDemo,
  logActivity
} from './lib/supabase';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { UserProfile, Area, LatLng, Order, AppNotification, ActivityLog } from './types';
import { NotificationService } from './services/notificationService';
import { calculateDistance, calculateETA } from './services/logisticsService';
import { MapContainer, TileLayer, Marker, Popup, Polygon } from 'react-leaflet';
import L from 'leaflet';

// Fix Leaflet marker icon issue
// @ts-ignore
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-shadow.png',
});

// Default Lagos focus for context
const LAGOS_CENTER = { lat: 6.5244, lng: 3.3792 };

// --- Theme Management ---
type Theme = 'dark' | 'light' | 'system';
const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => void;
}>({ theme: 'dark', setTheme: () => {} });

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme) || 'dark');

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      root.classList.add(systemTheme);
    } else {
      root.classList.add(theme);
    }

    localStorage.setItem('theme', theme);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

// Maps feature removed to ensure system stability
const useTheme = () => useContext(ThemeContext);

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

function AppContent() {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const { theme } = useTheme();

  useEffect(() => {
    // Initial session check
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user);
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const fbUser = session?.user ?? null;
      setUser(fbUser);
      
      if (fbUser) {
        // Log Login
        logActivity(fbUser.id, 'login');
        fetchProfile(fbUser);
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const fetchProfile = async (u: SupabaseUser) => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', u.id)
        .single();

      if (error && error.code === 'PGRST116') {
        // User does not exist, create profile
        const isAdmin = u.email === 'j3foodsandstores.logistics@gmail.com' || u.email === 'admin.demo@marketmap.pro';
        const newProfile: UserProfile = {
          uid: u.id,
          email: u.email || '',
          displayName: u.user_metadata?.full_name || 'Market Legend',
          role: isAdmin ? 'admin' : 'marketer',
          status: isAdmin ? 'active' : 'pending',
          isInside: true
        };
        
        await supabase.from('users').insert([{
          id: u.id,
          name: newProfile.displayName,
          email: newProfile.email,
          role: newProfile.role,
          assigned_area_id: null
        }]);
        
        setProfile(newProfile);
      } else if (data) {
        setProfile({
          uid: data.id,
          email: data.email,
          displayName: data.name,
          role: data.role,
          status: data.status || 'active', // Adding default status as it might not be in the table yet
          isInside: true,
          assignedAreaId: data.assigned_area_id
        });
      }
    } catch (err) {
      console.error("Profile fetch error:", err);
    } finally {
      setLoading(false);
    }

    // Subscribe to profile changes
    const channel = supabase
      .channel(`profile-${u.id}`)
      .on('postgres_changes', { 
        event: 'UPDATE', 
        schema: 'public', 
        table: 'users', 
        filter: `id=eq.${u.id}` 
      }, (payload) => {
        const data = payload.new;
        setProfile(prev => prev ? {
          ...prev,
          displayName: data.name,
          role: data.role,
          assignedAreaId: data.assigned_area_id
        } : null);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  };

  if (loading) return <LoadingScreen />;

  return (
    <div className={cn(
      "min-h-screen font-sans selection:bg-indigo-500/30 transition-colors duration-300",
      theme === 'dark' ? "bg-slate-950 text-slate-50" : "bg-slate-50 text-slate-950"
    )}>
      <AnimatePresence mode="wait">
        {!user ? (
          <LoginScreen key="login" />
        ) : (profile?.status === 'locked' || profile?.status === 'revoked') ? (
          <LockedScreen key="locked" />
        ) : profile?.role === 'admin' ? (
          <AdminDashboard key="admin" profile={profile} />
        ) : (
          <MarketerInterface key="marketer" profile={profile!} />
        )}
      </AnimatePresence>
    </div>
  );
}

// --- Screens ---

const LoginScreen: React.FC = () => {
  const [view, setView] = useState<'selection' | 'admin' | 'marketer'>('selection');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (authMode === 'login') {
        const { error } = await signInEmail(email, password);
        if (error) throw error;
      } else {
        const { data, error } = await signUpEmail(email, password);
        if (error) throw error;
        if (data.user) {
          const isAdmin = view === 'admin';
          const { error: profileError } = await supabase.from('users').insert([{
            id: data.user.id,
            name: email.split('@')[0],
            email: email,
            role: isAdmin ? 'admin' : 'marketer',
          }]);
          if (profileError) throw profileError;
        }
      }
    } catch (err: any) {
      setError(err.message || "Authentication failed. Verify coordinates and try again.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (role: 'admin' | 'marketer') => {
    setLoading(true);
    setError(null);
    try {
      const email = role === 'admin' ? 'admin.demo@marketmap.pro' : 'marketer.demo@marketmap.pro';
      const password = 'demoPassword123';
      
      const { error: signInError } = await signInEmail(email, password);
      
      if (signInError) {
        if (signInError.message.includes('Invalid login credentials')) {
          // Try to sign up if credentials fail for demo (assuming demo user doesn't exist yet in Supabase Auth)
          const { data, error: signUpError } = await signUpEmail(email, password);
          if (signUpError) throw signUpError;
          
          if (data.user) {
            await supabase.from('users').insert([{
              id: data.user.id,
              name: role === 'admin' ? 'HQ Commander' : 'Field Unit 01',
              email: email,
              role: role,
            }]);
          }
        } else {
          throw signInError;
        }
      }
    } catch (err: any) {
      setError("Demo access gateway restricted. " + (err.message || ""));
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleViewSwitch = (target: 'admin' | 'marketer' | 'selection') => {
    setView(target);
    setAuthMode('login');
    setError(null);
    setEmail('');
    setPassword('');
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 flex items-center justify-center p-6 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-from)_0%,_transparent_50%)] from-indigo-500/20 px-4"
    >
      <div className="max-w-md w-full space-y-10 text-center">
        <AnimatePresence mode="wait">
          {view === 'selection' ? (
            <motion.div 
              key="selection"
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -20, opacity: 0 }}
              className="space-y-12"
            >
              <div className="space-y-4">
                <div className="mx-auto w-24 h-24 bg-indigo-600 rounded-[2rem] flex items-center justify-center shadow-2xl shadow-indigo-500/50 rotate-3">
                  <Zap className="w-12 h-12 text-white fill-white" />
                </div>
                <h1 className="text-5xl font-black tracking-tighter italic leading-none">
                  MarketMap <span className="text-indigo-500">PRO</span>
                </h1>
                <p className="text-slate-400 text-sm font-bold tracking-widest uppercase opacity-60 italic">Enterprise Fleet Ops</p>
              </div>

              <div className="grid grid-cols-1 gap-4">
                 <button 
                  onClick={() => handleViewSwitch('admin')}
                  className="group p-8 bg-slate-900 border-2 border-indigo-500/30 rounded-[2.5rem] text-left hover:border-indigo-500 transition-all shadow-xl active:scale-[0.98]"
                 >
                   <div className="flex items-center justify-between mb-4">
                      <Shield className="w-8 h-8 text-indigo-400" />
                      <ChevronRight className="w-5 h-5 text-indigo-900 group-hover:text-indigo-400 transition-colors" />
                   </div>
                   <h3 className="text-xl font-black italic uppercase tracking-tight text-white">Logistics HQ</h3>
                   <p className="text-xs text-slate-500 font-bold mt-1 uppercase tracking-wider">Command & Control Center</p>
                 </button>

                 <button 
                  onClick={() => handleViewSwitch('marketer')}
                  className="group p-8 bg-white border-2 border-slate-100 rounded-[2.5rem] text-left hover:border-indigo-200 transition-all shadow-xl active:scale-[0.98]"
                 >
                   <div className="flex items-center justify-between mb-4">
                      <Navigation className="w-8 h-8 text-indigo-600" />
                      <ChevronRight className="w-5 h-5 text-slate-200 group-hover:text-indigo-400 transition-colors" />
                   </div>
                   <h3 className="text-xl font-black italic uppercase tracking-tight text-slate-950">Field Agent</h3>
                   <p className="text-xs text-slate-400 font-bold mt-1 uppercase tracking-wider">Lagos Distribution Module</p>
                 </button>
              </div>
            </motion.div>
          ) : view === 'admin' ? (
            <motion.div 
              key="admin"
              initial={{ x: 50, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -50, opacity: 0 }}
              className="space-y-8 p-10 bg-slate-900 border-2 border-indigo-500/30 rounded-[3rem] shadow-2xl relative overflow-hidden"
            >
              <div className="absolute inset-0 bg-indigo-500/5 pointer-events-none" />
              <button 
                onClick={() => handleViewSwitch('selection')}
                className="absolute top-6 left-6 p-2 bg-white/5 rounded-xl hover:bg-white/10 transition-colors"
              >
                <ChevronRight className="w-4 h-4 text-slate-400 rotate-180" />
              </button>
              
              <div className="mx-auto w-20 h-20 bg-indigo-600/20 border border-indigo-500/40 rounded-3xl flex items-center justify-center">
                <Shield className="w-10 h-10 text-indigo-400" />
              </div>
              
              <div className="space-y-2">
                <h2 className="text-3xl font-black tracking-tight italic uppercase text-white">HQ PORTAL</h2>
                <p className="text-xs text-indigo-400 font-mono uppercase tracking-[0.2em] font-bold">Admin Level Clearance</p>
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-4 pt-4 text-left">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest px-2 italic">Uplink ID (Email)</label>
                  <input 
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@marketmap.pro"
                    className="w-full bg-slate-800/50 border border-white/5 rounded-2xl p-4 text-white placeholder:text-slate-700 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-500 tracking-widest px-2 italic">Cipher (Password)</label>
                  <input 
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-800/50 border border-white/5 rounded-2xl p-4 text-white placeholder:text-slate-700 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>

                <button 
                  type="submit"
                  disabled={loading}
                  className="w-full bg-indigo-600 text-white py-5 rounded-2xl font-black flex items-center justify-center gap-3 shadow-xl hover:bg-indigo-500 active:scale-95 transition-all disabled:opacity-50"
                >
                  {loading ? (
                    <Zap className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      {authMode === 'login' ? 'INITIALIZE LINK' : 'CREATE PROTOCOL'}
                    </>
                  )}
                </button>

                <div className="flex justify-between items-center px-2">
                   <button 
                    type="button"
                    onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                    className="text-[10px] font-black text-indigo-400 hover:text-indigo-300 uppercase italic tracking-widest"
                   >
                     {authMode === 'login' ? 'Deploy New Unit' : 'Existing Command Link'}
                   </button>
                   <button 
                     type="button"
                     onClick={() => signIn()}
                     className="text-[10px] font-black text-slate-500 hover:text-white uppercase italic tracking-widest"
                   >
                     Google OAuth
                   </button>
                </div>
              </form>
              
              <div className="relative py-4 flex items-center justify-center">
                   <div className="absolute inset-x-0 h-px bg-white/5" />
                   <span className="relative z-10 bg-slate-900 px-4 text-[10px] font-black italic text-slate-700 uppercase">Strategic Access</span>
              </div>

              <button 
                onClick={() => handleDemoLogin('admin')}
                disabled={loading}
                className="w-full bg-slate-800 text-slate-300 py-4 rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-slate-700 transition-all border border-white/5"
              >
                {loading ? "Decrypting..." : "Initialize Admin Demo"}
              </button>
              
              {error && <p className="text-red-500 text-[10px] font-bold uppercase italic mt-4">{error}</p>}
            </motion.div>
          ) : (
            <motion.div 
              key="marketer"
              initial={{ x: -50, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 50, opacity: 0 }}
              className="space-y-8 p-10 bg-white border-2 border-slate-100 rounded-[3rem] shadow-2xl relative overflow-hidden"
            >
              <button 
                onClick={() => handleViewSwitch('selection')}
                className="absolute top-6 left-6 p-2 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <ChevronRight className="w-4 h-4 text-slate-400 rotate-180" />
              </button>
              
              <div className="mx-auto w-20 h-20 bg-indigo-600 rounded-3xl flex items-center justify-center shadow-xl shadow-indigo-600/20">
                <Navigation className="w-10 h-10 text-white" />
              </div>
              
              <div className="space-y-2">
                <h2 className="text-3xl font-black tracking-tight italic uppercase text-slate-950">FIELD PORTAL</h2>
                <p className="text-xs text-indigo-600 font-bold uppercase tracking-[0.2em]">Authorized Marketer Module</p>
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-4 pt-4 text-left">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest px-2 italic">Unit Identifier (Email)</label>
                  <input 
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="agent.01@marketmap.pro"
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 text-slate-950 placeholder:text-slate-300 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest px-2 italic">Access Key (Password)</label>
                  <input 
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 text-slate-950 placeholder:text-slate-300 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>

                <button 
                  type="submit"
                  disabled={loading}
                  className="w-full bg-slate-950 text-white py-5 rounded-2xl font-black flex items-center justify-center gap-3 shadow-xl hover:bg-slate-900 active:scale-95 transition-all disabled:opacity-50"
                >
                  {loading ? (
                    <Zap className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Zap className="w-4 h-4 fill-white" />
                      {authMode === 'login' ? 'INITIALIZE SIGNAL' : 'COMMISSION UNIT'}
                    </>
                  )}
                </button>

                <div className="flex justify-between items-center px-2">
                   <button 
                    type="button"
                    onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                    className="text-[10px] font-black text-indigo-600 hover:text-indigo-500 uppercase italic tracking-widest"
                   >
                     {authMode === 'login' ? 'Registration Protocol' : 'Existing Unit Login'}
                   </button>
                   <button 
                     type="button"
                     onClick={() => signIn()}
                     className="text-[10px] font-black text-slate-400 hover:text-slate-600 uppercase italic tracking-widest"
                   >
                     Google ID
                   </button>
                </div>
              </form>
              
              <div className="relative py-4 flex items-center justify-center">
                   <div className="absolute inset-x-0 h-px bg-slate-100" />
                   <span className="relative z-10 bg-white px-4 text-[10px] font-black italic text-slate-300 uppercase">Deployment Access</span>
              </div>

              <button 
                onClick={() => handleDemoLogin('marketer')}
                disabled={loading}
                className="w-full bg-slate-50 text-slate-500 py-4 rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-slate-100 transition-all border border-slate-100"
              >
                 {loading ? "Authenticating..." : "Launch Marketer Demo"}
              </button>
              {error && <p className="text-red-500 text-[10px] font-bold uppercase italic mt-4">{error}</p>}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex justify-center items-center gap-8 pt-8">
           <div className="text-center group">
              <p className="text-xs font-black text-slate-500 group-hover:text-indigo-400 transition-colors uppercase">PRO-BUILD</p>
              <p className="text-[8px] uppercase tracking-widest text-slate-400 font-black">Lagos Distribution</p>
           </div>
           <div className="w-px h-6 bg-slate-200 dark:bg-white/5" />
           <div className="text-center">
              <p className="text-xs font-black text-slate-500 uppercase">STABLE</p>
              <p className="text-[8px] uppercase tracking-widest text-slate-400 font-black">Protocol-Signature</p>
           </div>
        </div>
      </div>
    </motion.div>
  );
};

const LockedScreen: React.FC = () => {
  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 bg-red-950/20 backdrop-blur-xl flex items-center justify-center p-6"
    >
      <div className="max-w-md w-full bg-slate-900 border border-red-500/30 rounded-3xl p-8 text-center space-y-6 shadow-2xl">
        <div className="mx-auto w-16 h-16 bg-red-600/20 rounded-full flex items-center justify-center">
          <Lock className="w-8 h-8 text-red-500" />
        </div>
        <h2 className="text-2xl font-bold tracking-tight">Access Revoked</h2>
        <p className="text-slate-400 leading-relaxed text-sm">
          You wandered off the yard or your session was suspended. 
          The <span className="text-red-400 font-bold italic underline">Admin</span> has been notified.
        </p>
        <button 
          onClick={() => logOut()}
          className="w-full bg-slate-800 hover:bg-slate-700 py-3 rounded-xl font-semibold transition-colors"
        >
          Return to Login
        </button>
      </div>
    </motion.div>
  );
}

// --- Admin Dashboard ---

const AdminDashboard: React.FC<{ profile: UserProfile }> = ({ profile }) => {
  const [activeTab, setActiveTab] = useState<'tracking' | 'users' | 'areas' | 'logs'>('tracking');
  const [marketers, setMarketers] = useState<UserProfile[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);

  useEffect(() => {
    const fetchMarketers = async () => {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('role', 'marketer');
      
      if (data) {
        setMarketers(data.map(m => ({
          uid: m.id,
          email: m.email,
          displayName: m.name,
          role: m.role,
          status: m.status || 'active',
          isInside: m.is_inside !== false,
          assignedAreaId: m.assigned_area_id,
          lastLocation: m.last_location // Mapping may need adjustment based on table schema
        } as UserProfile)));
      }
    };

    fetchMarketers();

    const channel = supabase
      .channel('admin-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, fetchMarketers)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const fetchAreas = async () => {
      const { data, error } = await supabase
        .from('areas')
        .select('*');
      
      if (data) {
        setAreas(data.map(a => ({
          id: a.id,
          name: a.name,
          geo_boundary: a.geo_boundary,
          polygon: a.geo_boundary?.points || [],
          branchWhatsApp: a.branch_whatsapp,
          branchName: a.branch_name
        } as unknown as Area)));
      }
    };

    fetchAreas();

    const channel = supabase
      .channel('area-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'areas' }, fetchAreas)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <AdminHeader profile={profile} />
      <div className="flex-1 flex overflow-hidden">
        <aside className="w-20 lg:w-64 border-r border-indigo-500/10 bg-slate-900/30 flex flex-col items-center lg:items-start py-6 px-4 gap-2">
          <NavBtn icon={Navigation} label="Live Tracker" active={activeTab === 'tracking'} onClick={() => setActiveTab('tracking')} />
          <NavBtn icon={Users} label="The Crew" active={activeTab === 'users'} onClick={() => setActiveTab('users')} />
          <NavBtn icon={MapIcon} label="Turf Control" active={activeTab === 'areas'} onClick={() => setActiveTab('areas')} />
          <NavBtn icon={LayoutDashboard} label="Activity Logs" active={activeTab === 'logs'} onClick={() => setActiveTab('logs')} />
          <div className="mt-auto w-full">
            <NavBtn icon={LogOut} label="Emergency Exit" onClick={() => logOut()} className="text-red-400 hover:bg-red-500/10" />
          </div>
        </aside>

        <main className="flex-1 relative overflow-hidden bg-slate-950 dark:bg-slate-950 bg-slate-50">
          <AnimatePresence mode="wait">
            {activeTab === 'tracking' && <AdminMap marketers={marketers} areas={areas} key="tracking" />}
            {activeTab === 'users' && <AdminUsersList marketers={marketers} key="users" />}
            {activeTab === 'areas' && <AdminAreasList areas={areas} key="areas" />}
            {activeTab === 'logs' && <AdminActivityLogs key="logs" />}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

const AdminMap: React.FC<{ marketers: UserProfile[], areas: Area[] }> = ({ marketers, areas }) => {
  const [hoveredAreaId, setHoveredAreaId] = useState<string | null>(null);

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 flex flex-col overflow-hidden"
    >
      <div className="flex-1 relative w-full h-full">
        <MapContainer 
          center={[LAGOS_CENTER.lat, LAGOS_CENTER.lng]} 
          zoom={12} 
          style={{ height: '100%', width: '100%', zIndex: 0 }}
          zoomControl={false}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          />
          
          {/* Geofence Areas */}
          {areas.map(area => (
            area.points && area.points.length > 0 && (
              <Polygon
                key={area.id}
                positions={area.points.map(p => [p.lat, p.lng])}
                pathOptions={{
                  fillColor: hoveredAreaId === area.id ? '#6366f1' : '#4f46e5',
                  fillOpacity: hoveredAreaId === area.id ? 0.3 : 0.15,
                  color: '#4f46e5',
                  weight: 2,
                  dashArray: '5, 10'
                }}
              >
                <Popup>
                  <div className="p-2">
                    <h4 className="font-black uppercase text-xs italic text-indigo-600">{area.name}</h4>
                    <p className="text-[10px] text-slate-500 mt-1 uppercase font-bold">{area.description || 'Active Sector'}</p>
                    <div className="mt-2 text-[10px] bg-slate-100 p-2 rounded-lg font-black text-slate-700">
                      UNITS ASSIGNED: {marketers.filter(m => m.assignedAreaId === area.id).length}
                    </div>
                  </div>
                </Popup>
              </Polygon>
            )
          ))}

          {/* Marketer Markers */}
          {marketers.map(m => (
            m.lastLocation && (
              <Marker 
                key={m.uid} 
                position={[m.lastLocation.lat, m.lastLocation.lng]}
              >
                <Popup>
                  <div className="p-3 min-w-[180px]">
                    <div className="flex items-center gap-3 mb-2">
                      <div className={cn(
                        "w-2.5 h-2.5 rounded-full border border-white shadow-sm",
                        m.isInside === false ? "bg-red-500 animate-pulse" : "bg-green-500"
                      )} />
                      <h4 className="font-black uppercase text-xs italic tracking-tight">{m.displayName}</h4>
                    </div>
                    <div className="space-y-1 text-[10px] font-bold uppercase text-slate-500">
                      <p>STATUS: <span className={m.isInside === false ? "text-red-500" : "text-green-600"}>
                        {m.isInside === false ? 'BREACH DETECTED' : 'NOMINAL'}
                      </span></p>
                      <p>SIGNAL: {new Date(m.lastLocation.timestamp).toLocaleTimeString()}</p>
                      <p>COORDS: {m.lastLocation.lat.toFixed(4)}, {m.lastLocation.lng.toFixed(4)}</p>
                    </div>
                  </div>
                </Popup>
              </Marker>
            )
          ))}
        </MapContainer>

        {/* Status Overlay */}
        <div className="absolute top-6 left-6 z-[1000] flex flex-col gap-4 pointer-events-none">
          <motion.div 
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            className="pointer-events-auto bg-slate-900/90 backdrop-blur-xl p-5 rounded-[2rem] border border-white/10 shadow-2xl w-64"
          >
            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-4">Tactical Status</h4>
            <div className="space-y-4">
               <div className="flex items-center justify-between p-3 bg-white/5 rounded-2xl">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-green-400 shadow-[0_0_10px_rgba(74,222,128,0.5)]" />
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">On Ground</span>
                  </div>
                  <span className="text-lg font-black text-white">{marketers.filter(m => m.isInside !== false).length}</span>
               </div>
               <div className="flex items-center justify-between p-3 bg-red-500/10 rounded-2xl border border-red-500/20">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)] animate-pulse" />
                    <span className="text-[10px] font-black uppercase tracking-wider text-red-400">Breaches</span>
                  </div>
                  <span className="text-lg font-black text-red-500">{marketers.filter(m => m.isInside === false).length}</span>
               </div>
            </div>
          </motion.div>

          <motion.div 
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="pointer-events-auto bg-slate-900/90 backdrop-blur-xl p-5 rounded-[2rem] border border-white/10 shadow-2xl w-64"
          >
            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-4">Active Sectors</h4>
            <div className="space-y-1 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
               {areas.map(a => (
                 <button 
                  key={a.id} 
                  onMouseEnter={() => setHoveredAreaId(a.id)}
                  onMouseLeave={() => setHoveredAreaId(null)}
                  className={cn(
                    "w-full text-left p-3 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all flex items-center justify-between mb-1",
                    hoveredAreaId === a.id ? "bg-indigo-600 text-white translate-x-1" : "text-slate-400 hover:bg-white/5"
                  )}
                 >
                   <span>{a.name}</span>
                   <span className="opacity-40">{marketers.filter(m => m.assignedAreaId === a.id).length}U</span>
                 </button>
               ))}
               {areas.length === 0 && <p className="text-[10px] text-slate-600 italic font-bold">No zones mapped</p>}
            </div>
          </motion.div>
        </div>

        {/* Live Feed Overlay */}
        <div className="absolute top-6 right-6 z-[1000] pointer-events-none hidden lg:flex flex-col gap-4">
          <motion.div 
            initial={{ x: 20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            className="pointer-events-auto bg-slate-900/90 backdrop-blur-xl p-6 rounded-[2.5rem] border border-white/10 shadow-2xl w-80"
          >
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-black italic uppercase text-xs tracking-[0.2em] text-indigo-400">Operations Feed</h3>
              <div className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" />
            </div>
            
            <div className="max-h-[450px] overflow-y-auto space-y-3 pr-2 custom-scrollbar">
               {marketers.length === 0 && (
                 <div className="flex flex-col items-center justify-center py-16 text-slate-700 gap-4">
                    <Users className="w-8 h-8 opacity-10" />
                    <p className="text-[8px] font-black uppercase tracking-widest text-center opacity-40">Awaiting Signal Synchronization...</p>
                 </div>
               )}
               {marketers.map(m => (
                 <motion.div 
                  layout
                  key={m.uid} 
                  className="bg-white/5 border border-white/5 p-4 rounded-2xl flex items-start gap-4 hover:bg-white/10 transition-colors"
                 >
                    <div className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border",
                      m.isInside === false ? "bg-red-500/10 border-red-500/30 text-red-500 animate-pulse" : "bg-indigo-500/10 border-indigo-500/30 text-indigo-400"
                    )}>
                       {m.isInside === false ? <Shield className="w-5 h-5" /> : <MapPin className="w-5 h-5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                       <div className="flex items-center justify-between mb-1">
                          <h4 className="font-black italic uppercase text-[10px] tracking-tight text-white truncate">{m.displayName}</h4>
                          <span className={cn(
                            "text-[7px] font-black uppercase px-2 py-0.5 rounded-full border",
                            m.isInside === false ? "bg-red-500/20 border-red-500/30 text-red-500" : "bg-green-500/20 border-green-500/30 text-green-400"
                          )}>
                             {m.isInside === false ? "BREACH" : "OK"}
                          </span>
                       </div>
                       <div className="text-[8px] text-slate-500 font-black uppercase tracking-[0.05em]">
                          {m.lastLocation?.timestamp ? new Date(m.lastLocation.timestamp).toLocaleTimeString() : 'Signal Offline'}
                       </div>
                    </div>
                 </motion.div>
               ))}
            </div>
          </motion.div>

          <motion.div 
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.2 }}
            className="pointer-events-auto bg-indigo-600 p-6 rounded-[2rem] shadow-[0_20px_50px_rgba(79,70,229,0.4)] border border-indigo-400/30"
          >
             <h3 className="font-black italic uppercase text-[10px] tracking-[0.2em] text-indigo-200 mb-2">Network Integrity</h3>
             <div className="text-2xl font-black italic tracking-tighter text-white uppercase leading-none">SYSTEM CLEAR</div>
             <div className="mt-4 flex items-center justify-between text-[10px] font-black text-indigo-200/80 uppercase tracking-widest">
                <span>Active Geofences: {areas.length}</span>
                <span>Active Units: {marketers.length}</span>
             </div>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}

// --- Marketer Interface ---

const MarketerInterface: React.FC<{ profile: UserProfile }> = ({ profile }) => {
  const [assignedArea, setAssignedArea] = useState<Area | null>(null);
  const [clockedIn, setClockedIn] = useState(false);
  const [location, setLocation] = useState<LatLng | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [toast, setToast] = useState<AppNotification | null>(null);
  const [activeModal, setActiveModal] = useState<'stats' | 'vault' | 'security' | 'settings' | 'comms' | 'order' | null>(null);

  useEffect(() => {
    if (profile.assignedAreaId) {
      const fetchArea = async () => {
        const { data } = await supabase
          .from('areas')
          .select('*')
          .eq('id', profile.assignedAreaId)
          .single();
        if (data) {
          setAssignedArea({ 
            id: data.id, 
            name: data.name, 
            geo_boundary: data.geo_boundary,
            polygon: data.geo_boundary?.points || [],
            branchWhatsApp: data.branch_whatsapp,
            branchName: data.branch_name
          } as any);
        }
      };
      
      fetchArea();

      const channel = supabase
        .channel(`area-${profile.assignedAreaId}`)
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'areas', 
          filter: `id=eq.${profile.assignedAreaId}` 
        }, fetchArea)
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [profile.assignedAreaId]);

  // Listen for Notifications
  useEffect(() => {
    if (profile.uid) {
      const fetchNotifications = async () => {
        const { data } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', profile.uid)
          .order('created_at', { ascending: false });
        
        if (data) {
          const formatted = data.map(n => ({
            id: n.id,
            userId: n.user_id,
            title: n.title,
            message: n.message,
            type: n.type,
            read: n.read,
            createdAt: { toDate: () => new Date(n.created_at) } as any
          }));
          setNotifications(formatted as any);
        }
      };

      fetchNotifications();

      const channel = supabase
        .channel(`notifications-${profile.uid}`)
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'notifications', 
          filter: `user_id=eq.${profile.uid}` 
        }, (payload) => {
          if (payload.eventType === 'INSERT') {
            const n = payload.new;
            setToast({
              id: n.id,
              title: n.title,
              message: n.message,
              type: n.type,
              read: n.read,
              createdAt: { toDate: () => new Date(n.created_at) } as any
            } as any);
            
            NotificationService.sendNotification(n.title, {
              body: n.message,
              tag: n.id
            });

            setTimeout(() => setToast(null), 5000);
          }
          fetchNotifications();
        })
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [profile.uid]);

  // Listen for Orders in my area (Real-time alert)
  useEffect(() => {
    if (profile.assignedAreaId) {
      const fetchOrders = async () => {
        const { data } = await supabase
          .from('orders')
          .select('*')
          .eq('area_id', profile.assignedAreaId)
          .eq('status', 'pending');
        
        if (data) {
          setOrders(data.map(o => ({
            id: o.id,
            userId: o.user_id,
            areaId: o.area_id,
            customerName: o.customer_name,
            note: o.order_details,
            status: o.status,
            createdAt: { toDate: () => new Date(o.timestamp) } as any,
            location: o.location
          } as any)));
        }
      };

      fetchOrders();

      const channel = supabase
        .channel(`orders-${profile.assignedAreaId}`)
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'orders'
          // RLS or custom logic usually handles area filtering
        }, (payload: any) => {
          if (payload.new && payload.new.area_id === profile.assignedAreaId) {
            if (payload.eventType === 'INSERT') {
              const o = payload.new;
              const orderNotification = {
                id: o.id,
                userId: profile.uid,
                title: 'New Order Nearby!',
                message: `${o.customer_name} requested a pickup in your zone.`,
                type: 'info' as const,
                read: false,
                createdAt: { toDate: () => new Date(o.timestamp) } as any
              };
              setToast(orderNotification as any);
              NotificationService.sendNotification(orderNotification.title, {
                body: orderNotification.message,
                tag: `order-${o.id}`
              });
              setTimeout(() => setToast(null), 6000);
            }
            fetchOrders();
          }
        })
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [profile.assignedAreaId, profile.uid]);

  // Periodic Location Updates & Breach Detection
  useEffect(() => {
    const isPointInPolygon = (lat: number, lng: number, polygon: LatLng[]) => {
      let isInside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].lat, yi = polygon[i].lng;
        const xj = polygon[j].lat, yj = polygon[j].lng;
        
        const intersect = ((yi > lng) !== (yj > lng))
            && (lat < (xj - xi) * (lng - yi) / (yj - yi) + xi);
        if (intersect) isInside = !isInside;
      }
      return isInside;
    };

    const handleLocationUpdate = async (pos: GeolocationPosition) => {
       const newLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
       setLocation(newLoc);
       
       if (profile.uid) {
         try {
           const wasInside = profile.isInside !== false;
           let isNowInside = true;

           if (assignedArea && (assignedArea as any).polygon && (assignedArea as any).polygon.length >= 3) {
             isNowInside = isPointInPolygon(newLoc.lat, newLoc.lng, (assignedArea as any).polygon);
           }

           await supabase.from('users').update({
             last_location: { ...newLoc, timestamp: new Date().toISOString() },
             is_inside: isNowInside
           }).eq('id', profile.uid);

           // Also store in marketer_locations table as requested
           await supabase.from('marketer_locations').insert([{
             user_id: profile.uid,
             latitude: newLoc.lat,
             longitude: newLoc.lng,
             timestamp: new Date().toISOString()
           }]);

           if (wasInside && !isNowInside) {
             // Log violation
             logActivity(profile.uid, 'violation', {
               details: `Sector breach detected at ${newLoc.lat.toFixed(4)}, ${newLoc.lng.toFixed(4)}. Access revoked.`,
               areaId: profile.assignedAreaId
             });

             // Auto-revoke status for security
             await supabase.from('users').update({ status: 'revoked' }).eq('id', profile.uid);

             await supabase.from('notifications').insert([{
               user_id: profile.uid,
               title: 'SECURITY LOCKDOWN',
               message: 'Protocol violation: Sector breach. Device access revoked. Contact HQ for clearance.',
               type: 'alert',
               read: false,
               created_at: new Date().toISOString()
             }]);
           }
         } catch (err) {
           console.error("Location update failed:", err);
         }
       }
    };

    const watchId = navigator.geolocation.watchPosition(handleLocationUpdate, (err) => console.error(err), {
       enableHighAccuracy: true,
       maximumAge: 10000
    });

    return () => navigator.geolocation.clearWatch(watchId);
  }, [profile.uid, profile.isInside, profile.assignedAreaId, assignedArea]);

  const handleClockToggle = async () => {
    if (!location) return;
    try {
      const type = clockedIn ? 'out' : 'in';
      
      const payload: any = {
        user_id: profile.uid,
      };
      if (type === 'in') {
        payload.clock_in = new Date().toISOString();
      } else {
        payload.clock_out = new Date().toISOString();
      }

      await supabase.from('clock_in_out').insert([payload]);

      logActivity(profile.uid, clockedIn ? 'clock-out' : 'clock-in', {
        location,
        areaId: profile.assignedAreaId
      });
      setClockedIn(!clockedIn);
    } catch (err) {
      console.error("Clock toggle failed:", err);
    }
  };

  const handleSendOrder = async (customer: string, items: string) => {
    try {
      const { data: orderData, error: orderError } = await supabase.from('orders').insert([{
        user_id: profile.uid,
        area_id: profile.assignedAreaId || null,
        order_details: items,
        status: 'pending',
        timestamp: new Date().toISOString(),
        customer_name: customer, // Added customer name field to orders table schema as inferred from UI
        location: location
      }]).select().single();

      if (orderError) throw orderError;

      // Log activity
      logActivity(profile.uid, 'order', {
        details: `Order finalized for ${customer}`,
        orderId: orderData.id
      });

      const waNumber = assignedArea?.branchWhatsApp || "+2348000000000";
      const waText = `*MARKETMAP PRO - NEW ORDER*\n\n*Agent:* ${profile.displayName}\n*Customer:* ${customer}\n*Branch:* ${assignedArea?.branchName || 'N/A'}\n*Payload:* ${items}\n\n_System generated notification_`;
      
      window.open(`https://wa.me/${waNumber.replace(/\D/g, '')}?text=${encodeURIComponent(waText)}`, '_blank');
      
      setToast({
        id: Date.now().toString(),
        title: "TRANSMISSION SUCCESS",
        message: "Order data uplinked and WhatsApp link opened.",
        type: 'info',
        read: false,
        createdAt: new Date().toISOString()
      });
      setActiveModal(null);
    } catch (err) {
      console.error("Order transmission failed:", err);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden relative">
      <header className="h-14 bg-slate-900/50 backdrop-blur-md border-b border-indigo-500/10 flex items-center justify-between px-4 z-40">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-indigo-600 rounded-lg flex items-center justify-center">
             <Zap className="w-4 h-4 text-white fill-white" />
          </div>
          <span className="font-extrabold italic tracking-tighter text-xs uppercase">MARKETMAP <span className="text-indigo-400">PRO</span></span>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-[10px] text-right hidden xs:block">
             <div className="text-indigo-400 font-black uppercase leading-tight">{assignedArea?.name || 'Pending Turf'}</div>
             <div className="text-slate-500 font-bold">{clockedIn ? 'ON DUTY' : 'OFF DUTY'}</div>
          </div>
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setActiveModal('comms')}
              className="relative p-2 bg-white/5 rounded-xl border border-white/5 transition-colors hover:bg-white/10"
            >
              <Bell className="w-4 h-4" />
              {notifications.some(n => !n.read) && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border border-slate-900 animate-pulse" />
              )}
            </button>
            <button onClick={() => setSidebarOpen(true)} className="p-2 bg-white/5 rounded-xl border border-white/5">
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 relative flex flex-col p-4 gap-4 overflow-y-auto bg-slate-950">
        <div className="bg-slate-900 border border-white/5 rounded-3xl p-6 flex flex-col items-center justify-center text-center py-12 relative overflow-hidden group">
           <div className="absolute inset-0 bg-indigo-500/5 transition-colors group-hover:bg-indigo-500/10" />
           <div className={cn(
             "w-20 h-20 rounded-3xl flex items-center justify-center border-2 border-dashed mb-6 transition-all",
             profile.isInside === false ? "bg-red-500/10 border-red-500/50 text-red-500 animate-pulse" : "bg-indigo-500/10 border-indigo-500/50 text-indigo-400"
           )}>
              {profile.isInside === false ? <Shield className="w-10 h-10" /> : <Navigation className="w-10 h-10" />}
           </div>
           <h3 className="text-xl font-black italic uppercase tracking-tight text-white mb-2">
              {profile.isInside === false ? "Geofence Breach" : "Signal Active"}
           </h3>
           <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest max-w-[200px]">
              {profile.isInside === false 
                ? "Immediate relocation required. You have exited the assigned sector." 
                : `Transmission active from Sector ${assignedArea?.name || '---'}.`}
           </p>

           <div className="mt-8 grid grid-cols-2 gap-3 w-full max-w-xs">
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                 <div className="text-[8px] font-black uppercase text-slate-500 mb-1">LATITUDE</div>
                 <div className="text-xs font-mono font-bold text-white leading-none">{location?.lat.toFixed(6) || '---'}</div>
              </div>
              <div className="bg-white/5 p-3 rounded-2xl border border-white/5">
                 <div className="text-[8px] font-black uppercase text-slate-500 mb-1">LONGITUDE</div>
                 <div className="text-xs font-mono font-bold text-white leading-none">{location?.lng.toFixed(6) || '---'}</div>
              </div>
           </div>
        </div>

        <div className="bg-indigo-600 rounded-3xl p-6 shadow-[0_0_40px_rgba(79,70,229,0.2)]">
           <div className="flex items-center justify-between mb-4">
              <h3 className="font-black italic uppercase text-[10px] tracking-widest text-indigo-200">Session Intel</h3>
              <Zap className="w-4 h-4 text-white" />
           </div>
           <div className="space-y-4">
              <div className="flex items-center justify-between">
                 <span className="text-[10px] font-bold text-indigo-100 uppercase">Duty Status</span>
                 <span className="text-xs font-black text-white uppercase italic">{clockedIn ? "Active" : "Standby"}</span>
              </div>
              <div className="w-full bg-indigo-700 h-1 rounded-full overflow-hidden">
                 <div className="bg-white h-full transition-all duration-1000" style={{ width: clockedIn ? '100%' : '0%' }} />
              </div>
              <div className="flex items-center justify-between">
                 <span className="text-[10px] font-bold text-indigo-100 uppercase">Assigned Turf</span>
                 <span className="text-xs font-black text-white uppercase italic truncate max-w-[120px]">{assignedArea?.name || "Pending..."}</span>
              </div>
           </div>
        </div>

        {/* Target Intel (Active Orders with ETA) */}
        <div className="bg-slate-900 border border-white/5 rounded-3xl p-6">
           <div className="flex items-center justify-between mb-6">
              <h3 className="font-black italic uppercase text-[10px] tracking-widest text-indigo-400">Target Intel</h3>
              <div className="flex items-center gap-1.5 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20">
                 <span className="w-1 h-1 bg-indigo-400 rounded-full animate-pulse" />
                 <span className="text-[8px] font-black text-indigo-400 uppercase tracking-widest">{orders.length} ACTIVE</span>
              </div>
           </div>
           
           <div className="space-y-4">
              {orders.length === 0 ? (
                <div className="py-8 text-center border-2 border-dashed border-white/5 rounded-2xl">
                   <p className="text-[10px] font-bold text-slate-600 uppercase tracking-[0.2em]">No targets in sector.</p>
                </div>
              ) : (
                orders.map(order => {
                  let etaMin = null;
                  if (location && order.location) {
                    const dist = calculateDistance(location, order.location);
                    etaMin = calculateETA(dist);
                  }

                  return (
                    <div key={order.id} className="bg-white/2 border border-white/5 p-4 rounded-2xl flex items-start gap-4">
                       <div className="w-10 h-10 bg-indigo-500/10 border border-indigo-500/30 rounded-xl flex items-center justify-center shrink-0">
                          <ShoppingCart className="w-5 h-5 text-indigo-400" />
                       </div>
                       <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-1">
                             <h4 className="font-black italic uppercase text-xs tracking-tight text-white truncate pr-2">{order.customerName}</h4>
                             <span className="text-indigo-400 font-black italic text-xs shrink-0">
                                {etaMin !== null ? `${etaMin} MIN` : 'CALC...'}
                             </span>
                          </div>
                          <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-2">
                             {order.type}
                          </div>
                          <div className="flex items-center gap-2">
                             <div className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden">
                                <div className="h-full bg-indigo-500 w-1/3" />
                             </div>
                             <span className="text-[8px] font-black uppercase text-slate-600 tracking-tighter">ETA PRIORITY</span>
                          </div>
                       </div>
                    </div>
                  );
                })
              )}
           </div>
        </div>

        {/* Boundary Alert Overlay */}
        {profile.isInside === false && (
          <div className="absolute inset-x-0 top-4 px-4 pointer-events-none">
             <div className="bg-red-500 text-white p-3 rounded-2xl flex items-center justify-center gap-3 shadow-2xl animate-pulse">
                <AlertCircle className="w-5 h-5" />
                <span className="text-xs font-black uppercase italic">BOUNDARY BREACH DETECTED</span>
             </div>
          </div>
        )}

        {/* Controls Overlay */}
        <div className="absolute inset-x-0 bottom-0 p-6 flex flex-col gap-4 pointer-events-none">
           {!clockedIn ? (
             <motion.div 
               initial={{ y: 20, opacity: 0 }}
               animate={{ y: 0, opacity: 1 }}
               className="bg-indigo-600 p-5 rounded-3xl flex items-center justify-between pointer-events-auto shadow-2xl shadow-indigo-600/30 overflow-hidden"
             >
                <div className="flex items-center gap-4">
                   <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center">
                      <Clock className="w-6 h-6" />
                   </div>
                   <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-indigo-200">System Ready</p>
                      <p className="font-bold text-sm tracking-tight italic">Morning, Champ.</p>
                   </div>
                </div>
                <button 
                  onClick={handleClockToggle}
                  className="bg-white text-indigo-600 px-6 py-2.5 rounded-xl font-black uppercase text-[10px] shadow-lg active:scale-95 transition-transform"
                >
                  Start Shift
                </button>
             </motion.div>
           ) : (
             <div className="flex gap-3 pointer-events-auto">
                <button 
                  onClick={() => setActiveModal('order')}
                  className="flex-1 bg-white text-slate-950 p-4 rounded-2xl font-black flex items-center justify-center gap-3 shadow-2xl active:scale-95 transition-transform border-4 border-indigo-500/10"
                >
                  <ShoppingCart className="w-5 h-5 fill-slate-950" />
                  PLACE ORDER
                </button>
                <button 
                  onClick={handleClockToggle}
                  className="w-14 h-14 bg-red-600 text-white rounded-2xl flex items-center justify-center shadow-xl relative overflow-hidden active:scale-95 transition-transform"
                >
                   <LogOut className="w-6 h-6" />
                </button>
             </div>
           )}
        </div>
      </main>

      {/* Notifications Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div 
            initial={{ y: 50, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -50, opacity: 0, scale: 0.9 }}
            className="fixed bottom-24 left-4 right-4 z-50 pointer-events-none"
          >
             <div className="bg-slate-900 p-4 rounded-3xl border border-indigo-500/30 shadow-2xl flex items-start gap-4 pointer-events-auto max-w-sm mx-auto backdrop-blur-xl bg-slate-900/90">
                <div className={cn(
                  "w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-inner",
                  toast.type === 'alert' ? "bg-red-500/10 text-red-500 border border-red-500/20" : "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20"
                )}>
                   {toast.type === 'alert' ? <AlertCircle className="w-5 h-5" /> : (toast.title.includes('Order') ? <ShoppingCart className="w-5 h-5" /> : <Bell className="w-5 h-5" />)}
                </div>
                <div className="flex-1">
                   <h4 className="font-black italic uppercase text-[10px] tracking-tight">{toast.title}</h4>
                   <p className="text-slate-400 text-[10px] font-bold leading-relaxed mt-0.5">{toast.message}</p>
                </div>
                <button onClick={() => setToast(null)} className="p-1 hover:bg-white/5 rounded-lg transition-colors">
                   <X className="w-4 h-4 text-slate-500" />
                </button>
             </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {sidebarOpen && (
          <MarketerSidebar 
            onClose={() => setSidebarOpen(false)} 
            profile={profile} 
            onOpenNotifications={() => {
              setActiveModal('comms');
            }}
            onOpenModal={(modal: any) => setActiveModal(modal)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeModal === 'comms' && (
          <NotificationsList notifications={notifications} onClose={() => setActiveModal(null)} />
        )}
        {activeModal === 'order' && (
          <OrderFormModal 
            onClose={() => setActiveModal(null)} 
            onSubmit={handleSendOrder}
            location={location}
          />
        )}
        {activeModal === 'stats' && <StatsModal onClose={() => setActiveModal(null)} profile={profile} orders={orders} assignedArea={assignedArea} />}
        {activeModal === 'vault' && <OrderVaultModal onClose={() => setActiveModal(null)} profile={profile} />}
        {activeModal === 'security' && <SecurityModal onClose={() => setActiveModal(null)} profile={profile} assignedArea={assignedArea} />}
        {activeModal === 'settings' && <SettingsModal onClose={() => setActiveModal(null)} />}
      </AnimatePresence>
    </div>
  );
}

// --- Internal Parts ---

function AdminHeader({ profile }: { profile: UserProfile }) {
  const { theme, setTheme } = useTheme();

  return (
    <header className="h-16 border-b border-white/5 flex items-center justify-between px-8 bg-slate-950 dark:bg-slate-950 bg-white z-50">
       <div className="flex items-center gap-4">
          <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center shadow-xl shadow-indigo-600/20">
             <Shield className="w-5 h-5 text-white" />
          </div>
          <h1 className="text-lg font-black italic tracking-tighter uppercase leading-none">MarketMap <span className="text-indigo-400">Pro</span></h1>
       </div>
       <div className="flex items-center gap-6">
          <div className="flex items-center bg-slate-900/50 dark:bg-white/5 p-1 rounded-xl">
             <button onClick={() => setTheme('light')} className={cn("p-2 rounded-lg transition-all", theme === 'light' ? "bg-white dark:bg-white/10 shadow text-indigo-600" : "text-slate-500 hover:text-slate-300")}><Sun className="w-4 h-4" /></button>
             <button onClick={() => setTheme('dark')} className={cn("p-2 rounded-lg transition-all", theme === 'dark' ? "bg-white dark:bg-white/10 shadow text-indigo-600" : "text-slate-500 hover:text-slate-300")}><Moon className="w-4 h-4" /></button>
             <button onClick={() => setTheme('system')} className={cn("p-2 rounded-lg transition-all", theme === 'system' ? "bg-white dark:bg-white/10 shadow text-indigo-600" : "text-slate-500 hover:text-slate-300")}><Monitor className="w-4 h-4" /></button>
          </div>
          <div className="hidden sm:block text-right">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Authorized Admin</p>
            <p className="font-bold text-xs">{profile.displayName}</p>
          </div>
          <div className="w-10 h-10 bg-slate-900 dark:bg-slate-900 bg-slate-100 border border-white/5 rounded-xl flex items-center justify-center shadow-inner">
             <Settings className="w-4 h-4 text-indigo-400" />
          </div>
       </div>
    </header>
  );
}

interface NavBtnProps {
  icon: any;
  label: string;
  active?: boolean;
  onClick: () => void;
  className?: string;
}

function NavBtn({ icon: Icon, label, active, onClick, className }: NavBtnProps) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "w-full flex items-center gap-4 p-3.5 rounded-2xl transition-all duration-500 relative group overflow-hidden",
        active ? "bg-indigo-600 text-white shadow-xl shadow-indigo-600/20" : "text-slate-500 hover:bg-white/5 hover:text-slate-300",
        className
      )}
    >
      <Icon className="w-5 h-5 shrink-0" />
      <span className="hidden lg:block font-bold tracking-tight text-sm uppercase italic">{label}</span>
      {active && <motion.div layoutId="nav-pulse" className="absolute left-0 w-1 h-6 bg-white rounded-full ml-1" />}
    </button>
  );
}

const AdminUsersList: React.FC<{ marketers: UserProfile[] }> = ({ marketers }) => {
  const [areas, setAreas] = useState<Area[]>([]);

  useEffect(() => {
    const fetchAreas = async () => {
      const { data } = await supabase.from('areas').select('*');
      if (data) {
        setAreas(data.map(a => ({
          id: a.id,
          name: a.name,
          geo_boundary: a.geo_boundary,
          polygon: a.geo_boundary?.points || [],
          branchWhatsApp: a.branch_whatsapp,
          branchName: a.branch_name
        } as unknown as Area)));
      }
    };
    fetchAreas();
    const channel = supabase.channel('users-areas-sync').on('postgres_changes', { event: '*', schema: 'public', table: 'areas' }, fetchAreas).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const handleAssignArea = async (userId: string) => {
    const areaName = prompt("Enter specific Zone ID to assign (e.g. LAG-SUR-01):");
    if (!areaName) return;
    
    try {
      const { error } = await supabase
        .from('users')
        .update({ assigned_area_id: areaName })
        .eq('id', userId);
      if (error) throw error;
      alert("Deployment targets updated.");
    } catch (err) {
      console.error("Area assignment failed:", err);
    }
  };

  const handleToggleStatus = async (userProfile: UserProfile) => {
    const newStatus = userProfile.status === 'active' ? 'suspended' : 'active';
    try {
      const { error } = await supabase
        .from('users')
        .update({ status: newStatus })
        .eq('id', userProfile.uid);
      if (error) throw error;
    } catch (err) {
      console.error("Status toggle failed:", err);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-8 space-y-8 h-full overflow-y-auto"
    >
       <div className="flex items-end justify-between">
          <div>
             <h2 className="text-3xl font-black tracking-tighter italic dark:text-white text-slate-900 uppercase underline decoration-indigo-600/30 decoration-8 underline-offset-4">BOOTS ON GROUND</h2>
             <p className="text-xs text-indigo-400 font-bold uppercase tracking-widest mt-1">Fleet Management & Oversight</p>
          </div>
          <div className="bg-white dark:bg-slate-900 px-4 py-2 rounded-xl border border-slate-200 dark:border-white/5 text-xs font-bold text-slate-500 dark:text-slate-400 shadow-sm">
             {marketers.length} Total Units
          </div>
       </div>
       <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {marketers.length === 0 && <p className="col-span-full py-20 text-center text-slate-400 italic">No marketers recruited yet...</p>}
          {marketers.map(m => (
            <div key={m.uid} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/5 p-6 rounded-[2.5rem] hover:border-indigo-400/20 transition-all group shadow-sm hover:shadow-md relative overflow-hidden">
               {m.status === 'revoked' && (
                 <div className="absolute inset-0 bg-red-500/5 backdrop-blur-[2px] flex items-center justify-center z-10">
                    <div className="bg-red-600 text-white px-4 py-1 rounded-full text-[10px] font-black uppercase rotate-[-5deg] shadow-lg">LOCKDOWN ACTIVE</div>
                 </div>
               )}
               <div className="flex justify-between items-start mb-6">
                  <div className="w-14 h-14 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl flex items-center justify-center font-black text-indigo-500 text-xl">
                     {m.displayName?.charAt(0)}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                     <span className={cn(
                       "text-[8px] uppercase font-black px-2 py-1 rounded-lg border",
                       m.status === 'active' ? "bg-green-500/10 text-green-500 border-green-500/20" : 
                       m.status === 'revoked' ? "bg-red-500/10 text-red-500 border-red-500/20" :
                       "bg-orange-500/10 text-orange-500 border-orange-500/20"
                     )}>
                       {m.status}
                     </span>
                     <span className="text-[10px] font-bold text-slate-400">SIGNATURE: {m.uid.slice(0, 8)}</span>
                  </div>
               </div>
               <h3 className="font-bold text-lg tracking-tight mb-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors uppercase italic text-slate-900 dark:text-white">{m.displayName}</h3>
               <p className="text-xs text-slate-500 font-medium mb-6 lowercase">{m.email}</p>
               
               <div className="space-y-2">
                  <button 
                    onClick={() => handleAssignArea(m.uid)}
                    className="flex w-full items-center justify-between text-[10px] font-black uppercase bg-slate-50 dark:bg-white/5 p-3 rounded-2xl border border-slate-100 dark:border-white/5 hover:border-indigo-300 transition-all"
                  >
                     <span className="text-slate-400">ASSIGN TURF</span>
                     <span className="text-indigo-600 dark:text-indigo-300 flex items-center gap-1">
                        {m.assignedAreaId || "SELECT"}
                        <ChevronRight className="w-3 h-3" />
                     </span>
                  </button>
                  
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase bg-slate-50 dark:bg-white/5 p-3 rounded-2xl border border-slate-100 dark:border-white/5">
                     <span className="text-slate-400">FIELD STATUS</span>
                     <span className={m.isInside !== false ? "text-green-600 dark:text-green-400" : "text-red-500"}>
                        {m.isInside !== false ? "ONLINE & SECURE" : "PERIMETER BREACH"}
                     </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-4">
                     <button 
                      onClick={() => handleToggleStatus(m)}
                      className={cn(
                        "flex items-center justify-center gap-2 py-3 text-[10px] font-black uppercase rounded-2xl border transition-all",
                        m.status === 'active' ? "bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-red-50 hover:text-red-600 hover:border-red-200" : "bg-green-500/10 text-green-600 border-green-500/20 hover:bg-green-500 hover:text-white"
                      )}
                     >
                        <Shield className="w-3.5 h-3.5" />
                        {m.status === 'active' ? "SUSPEND" : "APPROVE"}
                     </button>
                     <button 
                      onClick={() => handleSendAlert(m)}
                      className="flex items-center justify-center gap-2 py-3 bg-indigo-500/10 text-indigo-500 text-[10px] font-black uppercase rounded-2xl border border-indigo-500/20 hover:bg-indigo-600 hover:text-white transition-all shadow-sm"
                     >
                        <Bell className="w-3.5 h-3.5" />
                        PDR
                     </button>
                  </div>
               </div>
            </div>
          ))}
       </div>
    </motion.div>
  );
}

const handleSendAlert = async (marketer: UserProfile) => {
  const title = prompt("Enter Alert Title", "System Directives");
  const message = prompt("Enter Alert Message", "Update your status immediately. Distribution targets updated.");
  
  if (title && message) {
    try {
      const { error } = await supabase.from('notifications').insert([{
        user_id: marketer.uid,
        title,
        message,
        type: 'info',
        read: false,
        created_at: new Date().toISOString()
      }]);
      if (error) throw error;
      alert(`Alert transmitted to ${marketer.displayName}`);
    } catch (err) {
      console.error("Notification failed:", err);
    }
  }
};

const NotificationsList: React.FC<{ notifications: AppNotification[], onClose: () => void }> = ({ notifications, onClose }) => {
  const markAsRead = async (n: AppNotification) => {
    if (n.read) return;
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', n.id);
      if (error) throw error;
    } catch (err) {
      console.error("Mark as read failed:", err);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
       <motion.div 
         initial={{ opacity: 0 }}
         animate={{ opacity: 1 }}
         exit={{ opacity: 0 }}
         onClick={onClose}
         className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
       />
       <motion.div 
         initial={{ scale: 0.9, opacity: 0 }}
         animate={{ scale: 1, opacity: 1 }}
         exit={{ scale: 0.9, opacity: 0 }}
         className="relative w-full max-w-md bg-slate-900 border border-white/5 rounded-3xl p-8 flex flex-col gap-6 shadow-2xl max-h-[80vh]"
       >
          <div className="flex items-center justify-between">
             <h2 className="text-xl font-black tracking-tight uppercase italic text-white underline decoration-indigo-600 underline-offset-8">COMMS HUB</h2>
             <button onClick={onClose} className="p-2 bg-white/5 rounded-xl border border-white/5 text-white">
                <X className="w-4 h-4" />
             </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 pr-2 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-white/5">
             {notifications.length === 0 && (
               <div className="py-12 text-center text-slate-500 text-[10px] font-bold uppercase tracking-widest italic">
                  Airwaves are silent...
               </div>
             )}
             {notifications.map(n => (
               <div 
                 key={n.id} 
                 onClick={() => markAsRead(n)}
                 className={cn(
                   "p-4 rounded-2xl border transition-all cursor-pointer relative overflow-hidden group",
                   n.read ? "bg-white/2 border-white/5" : "bg-indigo-600/5 border-indigo-500/20 shadow-lg shadow-indigo-500/5 ring-1 ring-indigo-500/10"
                 )}
               >
                  {!n.read && <div className="absolute top-0 right-0 w-16 h-1 bg-indigo-500 shadow-[0_0_10px_#6366f1]" />}
                  <div className="flex items-start gap-4">
                     <div className={cn(
                       "w-8 h-8 rounded-xl flex items-center justify-center shrink-0",
                       n.type === 'alert' ? "bg-red-500/10 text-red-500" : (n.title.includes('Order') ? "bg-orange-500/10 text-orange-400" : "bg-indigo-500/10 text-indigo-400")
                     )}>
                        {n.type === 'alert' ? <AlertCircle className="w-4 h-4" /> : (n.title.includes('Order') ? <ShoppingCart className="w-4 h-4" /> : <Bell className="w-4 h-4" />)}
                     </div>
                     <div className="flex-1 min-w-0">
                        <h4 className="font-black italic uppercase text-xs tracking-tight group-hover:text-indigo-400 transition-colors text-white">{n.title}</h4>
                        <p className="text-slate-400 text-[10px] font-bold leading-relaxed mt-1">{n.message}</p>
                        <p className="text-slate-600 text-[8px] font-black uppercase tracking-widest mt-2">
                           {n.createdAt?.toDate?.()?.toLocaleString() || 'Just now'}
                        </p>
                     </div>
                  </div>
               </div>
             ))}
          </div>
       </motion.div>
    </div>
  );
};

const AdminAreaProp = ({ label, value, isHighlight }: { label: string, value: string, isHighlight?: boolean }) => (
  <div className="flex items-center justify-between text-[10px] font-bold uppercase py-1 border-b border-slate-100 dark:border-white/5 last:border-0">
     <span className="text-slate-400">{label}</span>
     <span className={isHighlight ? "text-indigo-600 dark:text-indigo-400 italic" : "text-slate-600 dark:text-slate-300"}>{value}</span>
  </div>
);

const AdminAreasList: React.FC<{ areas: Area[] }> = ({ areas }) => {
  const [showForm, setShowForm] = useState(false);

  const addMockOrder = async (areaId: string) => {
    try {
      const lat = LAGOS_CENTER.lat + (Math.random() - 0.5) * 0.05;
      const lng = LAGOS_CENTER.lng + (Math.random() - 0.5) * 0.05;

      const { error } = await supabase.from('orders').insert([{
        customer_name: `Customer ${Math.floor(Math.random() * 9000) + 1000}`,
        order_details: 'Logistics Pickup - Mock Order',
        area_id: areaId,
        status: 'pending',
        location: { lat, lng },
        timestamp: new Date().toISOString()
      }]);
      if (error) throw error;
      alert("Order deployed to the zone. Marketers briefed.");
    } catch (err) {
      console.error("Mock order failed:", err);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-8 space-y-8 h-full overflow-y-auto"
    >
       <div className="flex items-end justify-between">
          <div>
             <h2 className="text-3xl font-black tracking-tighter italic uppercase text-slate-900 dark:text-white">THE TURF LIST</h2>
             <p className="text-xs text-indigo-400 font-bold uppercase tracking-widest mt-1">Active Distribution Zones</p>
          </div>
          <button 
            onClick={() => setShowForm(true)}
            className="bg-indigo-600 hover:bg-indigo-500 px-6 py-2.5 rounded-2xl text-xs font-black uppercase shadow-xl shadow-indigo-600/20 transition-all active:scale-95 text-white"
          >
            DEFINE NEW TURF
          </button>
       </div>

       <AnimatePresence>
         {showForm && (
           <NewAreaForm onClose={() => setShowForm(false)} />
         )}
       </AnimatePresence>

       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {areas.length === 0 && <p className="col-span-full py-20 text-center text-slate-400 italic">Lagos map is currently empty...</p>}
          {areas.map(a => (
            <div key={a.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/5 p-6 rounded-[2rem] group relative shadow-sm hover:shadow-md transition-all">
               <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center">
                     <MapIcon className="w-5 h-5 text-indigo-500" />
                  </div>
                  <div className="flex-1">
                      <h3 className="font-bold dark:text-slate-100 text-slate-800 uppercase italic tracking-tight">{a.name}</h3>
                   </div>
                   <button 
                     onClick={() => addMockOrder(a.id)}
                     className="p-2 bg-indigo-500/10 hover:bg-indigo-600 hover:text-white rounded-lg text-[8px] font-black uppercase text-indigo-500 transition-all"
                   >
                     MOCK
                   </button>
               </div>
               <div className="space-y-1">
                  <AdminAreaProp label="Branch" value={a.branchName || "NO DATA"} />
                  <AdminAreaProp label="WhatsApp" value={a.branchWhatsApp || "UNLINKED"} isHighlight />
               </div>
            </div>
          ))}
       </div>
    </motion.div>
  );
}

const AdminActivityLogs: React.FC = () => {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLogs = async () => {
      const { data, error } = await supabase
        .from('logs')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(50);
      
      if (data) {
        setLogs(data.map(log => ({
          id: log.id,
          userId: log.user_id,
          userName: log.user_name || 'Agent', // Assuming we might want to join users table if name not in logs
          type: log.action,
          metadata: typeof log.details === 'string' ? JSON.parse(log.details) : log.details,
          timestamp: { toDate: () => new Date(log.timestamp) } as any
        } as any)));
      }
      setLoading(false);
    };

    fetchLogs();

    const channel = supabase
      .channel('logs-updates')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'logs' }, fetchLogs)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-8 space-y-8 h-full overflow-y-auto"
    >
       <div className="flex items-end justify-between">
          <div>
             <h2 className="text-3xl font-black tracking-tighter italic uppercase text-slate-900 dark:text-white">DEPLOYMENT LOGS</h2>
             <p className="text-xs text-indigo-400 font-bold uppercase tracking-widest mt-1">Audit Trail & Field Intel</p>
          </div>
       </div>

       <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/5 rounded-[2.5rem] overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
             <table className="w-full text-left border-collapse">
                <thead>
                   <tr className="bg-slate-50 dark:bg-white/5">
                      <th className="p-5 text-[10px] font-black uppercase text-slate-400 tracking-widest italic border-b border-slate-100 dark:border-white/5">Timestamp</th>
                      <th className="p-5 text-[10px] font-black uppercase text-slate-400 tracking-widest italic border-b border-slate-100 dark:border-white/5">Agent</th>
                      <th className="p-5 text-[10px] font-black uppercase text-slate-400 tracking-widest italic border-b border-slate-100 dark:border-white/5">Action</th>
                      <th className="p-5 text-[10px] font-black uppercase text-slate-400 tracking-widest italic border-b border-slate-100 dark:border-white/5">Intelligence</th>
                   </tr>
                </thead>
                <tbody>
                   {loading ? (
                     <tr><td colSpan={4} className="p-20 text-center text-indigo-400"><Zap className="w-10 h-10 animate-pulse mx-auto" /></td></tr>
                   ) : logs.length === 0 ? (
                     <tr><td colSpan={4} className="p-20 text-center text-slate-500 font-bold uppercase text-[10px] italic">No logs detected in the link.</td></tr>
                   ) : logs.map(log => (
                     <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-white/2 transition-colors">
                        <td className="p-5 border-b border-slate-100 dark:border-white/5 text-[10px] font-bold text-slate-500 whitespace-nowrap">
                           {log.timestamp?.toDate?.()?.toLocaleString() || '---'}
                        </td>
                        <td className="p-5 border-b border-slate-100 dark:border-white/5">
                           <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-indigo-500/10 rounded-lg flex items-center justify-center text-indigo-400 text-[10px] font-black">
                                 {log.userName?.charAt(0)}
                              </div>
                              <span className="text-[10px] font-black italic uppercase text-slate-700 dark:text-slate-100">{log.userName}</span>
                           </div>
                        </td>
                        <td className="p-5 border-b border-slate-100 dark:border-white/5">
                           <span className={cn(
                             "text-[8px] font-black uppercase px-2 py-1 rounded-full border",
                             log.type === 'violation' ? "bg-red-500/10 text-red-500 border-red-500/20" : 
                             log.type === 'order' ? "bg-orange-500/10 text-orange-500 border-orange-500/20" :
                             "bg-indigo-500/10 text-indigo-400 border-indigo-500/20"
                           )}>
                              {log.type}
                           </span>
                        </td>
                        <td className="p-5 border-b border-slate-100 dark:border-white/5 text-[10px] font-bold text-slate-500">
                           {log.metadata?.details || log.metadata?.areaName || 'Standard protocol'}
                        </td>
                     </tr>
                   ))}
                </tbody>
             </table>
          </div>
       </div>
    </motion.div>
  );
};

const NewAreaForm: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [name, setName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [polygon, setPolygon] = useState<LatLng[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleMapClick = (e: any) => {
    const lat = e.detail.latLng.lat;
    const lng = e.detail.latLng.lng;
    
    // Bounds restricted to Lagos roughly
    if (lat < 6.3 || lat > 6.75 || lng < 3.1 || lng > 3.65) {
      setError("Turf must be within Lagos boundaries. Stay in the yard.");
      return;
    }
    
    setError(null);
    setPolygon(prev => [...prev, { lat, lng }]);
  };

  const handleSave = async () => {
    if (!name || !branchName || !whatsapp) {
      setError("All fields required. Don't be sloppy.");
      return;
    }
    if (polygon.length < 3) {
      setError("A zone needs at least 3 points. Draw a real shape.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from('areas').insert([{
        name,
        branch_name: branchName,
        branch_whatsapp: whatsapp.startsWith('+') ? whatsapp : `+${whatsapp}`,
        geo_boundary: { points: polygon },
        assigned_marketer_id: null
      }]);
      if (error) throw error;
      onClose();
    } catch (err) {
      console.error("Area creation failed:", err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div 
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        className="max-w-4xl w-full bg-white dark:bg-slate-900 rounded-[3rem] shadow-2xl overflow-hidden flex flex-col md:flex-row h-[90vh]"
      >
        <div className="w-full md:w-1/2 p-8 flex flex-col gap-8 overflow-y-auto border-b md:border-b-0 md:border-r border-slate-100 dark:border-white/5">
           <div className="flex items-center justify-between">
              <h2 className="text-2xl font-black tracking-tight italic uppercase text-slate-900 dark:text-white underline decoration-indigo-600 underline-offset-8">CARVE NEW TURF</h2>
              <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-white/5 rounded-xl transition-colors">
                 <X className="w-5 h-5 text-slate-400" />
              </button>
           </div>

           {error && (
             <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-2xl flex items-center gap-3 text-red-500 text-xs font-bold leading-tight uppercase italic animate-shake">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
             </div>
           )}

           <div className="space-y-4">
              <FormGroup label="Area Designation" placeholder="e.g., Alimosho North" value={name} onChange={setName} />
              <FormGroup label="Logistics Branch" placeholder="e.g., Ikeja Industrial Hub" value={branchName} onChange={setBranchName} />
              <FormGroup label="WhatsApp Link" placeholder="e.g., 2348030000000" value={whatsapp} onChange={setWhatsapp} type="tel" />
           </div>

           <div className="mt-4 p-4 bg-indigo-500/5 rounded-2xl border border-indigo-500/10">
              <p className="text-[10px] font-black uppercase text-indigo-400 tracking-widest mb-1 italic">Geometry Protocol</p>
              <p className="text-[10px] text-slate-500 font-bold leading-relaxed">Click on the map to place vertices. A minimum of 3 points is required to initialize a geofence sector.</p>
           </div>

           <div className="mt-auto pt-8 flex gap-4">
              <button 
                onClick={() => setPolygon([])}
                className="flex-1 bg-slate-100 dark:bg-white/5 text-slate-500 hover:text-slate-900 dark:hover:text-white py-4 rounded-2xl font-black uppercase text-[10px] transition-all"
              >
                Reset Geometry
              </button>
              <button 
                onClick={handleSave}
                disabled={saving}
                className="flex-[2] bg-indigo-600 text-white hover:bg-indigo-500 py-4 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-indigo-600/20 transition-all flex items-center justify-center gap-2"
              >
                {saving ? "Deploying..." : "Activate Sector"}
              </button>
           </div>
        </div>

        <div className="flex-1 relative bg-slate-800 flex items-center justify-center p-8 text-center">
             <div className="bg-slate-900 border border-white/5 p-8 rounded-3xl max-w-sm">
                <Lock className="w-12 h-12 text-slate-800 mx-auto mb-6" />
                <h3 className="text-white font-black italic uppercase tracking-tight text-sm mb-2">Protocol Restricted</h3>
                <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest leading-relaxed">
                   Visual geofence carving is currently restricted to ensure system stability. Contact system administrator for manual coordinate upload.
                </p>
             </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

function FormGroup({ label, value, onChange, placeholder, type = "text" }: any) {
  return (
    <div className="space-y-1.5">
       <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block ml-1">{label}</label>
       <input 
         type={type}
         value={value}
         onChange={(e) => onChange(e.target.value)}
         placeholder={placeholder}
         className="w-full bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 rounded-2xl p-4 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-slate-300 dark:placeholder:text-slate-700 dark:text-white text-slate-900"
       />
    </div>
  );
}

function MarketerSidebar({ onClose, profile, onOpenNotifications, onOpenModal }: any) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
       <motion.div 
         initial={{ opacity: 0 }}
         animate={{ opacity: 1 }}
         exit={{ opacity: 0 }}
         onClick={onClose}
         className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
       />
       <motion.div 
         initial={{ x: '100%' }}
         animate={{ x: 0 }}
         exit={{ x: '100%' }}
         transition={{ type: 'spring', damping: 25, stiffness: 200 }}
         className="relative w-80 h-full bg-slate-900 border-l border-indigo-500/20 p-8 flex flex-col gap-8 shadow-2xl"
       >
          <div className="flex items-center justify-between">
             <h2 className="text-2xl font-black tracking-tighter uppercase italic text-indigo-500 underline decoration-indigo-500/20 underline-offset-4">Mission Ops</h2>
             <button onClick={onClose} className="p-2.5 bg-white/5 rounded-xl border border-white/5">
                <X className="w-5 h-5" />
             </button>
          </div>
          
          <div className="space-y-8">
             <div className="bg-indigo-600/10 border border-indigo-500/20 p-5 rounded-3xl flex items-center gap-4 relative overflow-hidden group">
                <div className="absolute inset-x-0 bottom-0 h-1 bg-indigo-600 opacity-20" />
                <div className="w-14 h-14 bg-indigo-600 rounded-2xl flex items-center justify-center font-black text-xl shadow-lg ring-2 ring-white/10 group-hover:rotate-6 transition-transform">
                   {profile.displayName?.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                   <p className="font-black text-lg truncate tracking-tight">{profile.displayName}</p>
                   <p className="text-[10px] text-indigo-300 font-black uppercase tracking-[0.2em]">{profile.role}</p>
                </div>
             </div>
             
             <div className="space-y-2">
                <MenuAction icon={Bell} label="Comms Hub" onClick={() => { onOpenNotifications(); onClose(); }} />
                <MenuAction 
                  icon={Zap} 
                  label="Push Protocols" 
                  onClick={async () => {
                    const granted = await NotificationService.requestPermission();
                    if (granted) {
                      alert("Protocol Activated: Push Notifications Enabled.");
                    } else {
                      alert("Permission Denied. Check browser settings to enable field alerts.");
                    }
                  }} 
                />
                <MenuAction icon={LayoutDashboard} label="Dominance Stats" onClick={() => { onOpenModal('stats'); onClose(); }} />
                <MenuAction icon={ShoppingCart} label="Order Vault" onClick={() => { onOpenModal('vault'); onClose(); }} />
                <MenuAction icon={Shield} label="Security Protocol" onClick={() => { onOpenModal('security'); onClose(); }} />
                <MenuAction icon={Settings} label="Ops Settings" onClick={() => { onOpenModal('settings'); onClose(); }} />
             </div>
          </div>

          <div className="mt-auto space-y-4">
             <div className="bg-slate-950 p-4 rounded-2xl border border-white/5 text-[10px] font-bold text-slate-500 leading-relaxed italic">
                "Speed is life. Data is power. Dominate the street."
             </div>
             <button onClick={() => logOut()} className="w-full group flex items-center gap-4 p-4 bg-red-500/10 text-red-500 rounded-2xl font-black uppercase text-xs tracking-widest transition-all hover:bg-red-500/20 active:scale-95">
                <LogOut className="w-5 h-5 group-hover:animate-pulse" />
                Terminate Link
             </button>
          </div>
       </motion.div>
    </div>
  );
}

function MenuAction({ icon: Icon, label, onClick }: any) {
  return (
    <button 
      onClick={onClick}
      className="w-full flex items-center gap-4 p-4 rounded-2xl hover:bg-white/5 transition-all group overflow-hidden relative"
    >
       <div className="absolute inset-0 bg-indigo-600/0 group-hover:bg-indigo-600/5 transition-colors" />
       <Icon className="w-5 h-5 text-slate-500 group-hover:text-indigo-400 transition-colors" />
       <span className="font-bold text-sm tracking-tight text-slate-400 group-hover:text-white transition-colors">{label}</span>
       <ChevronRight className="w-4 h-4 ml-auto text-slate-700 group-hover:text-indigo-900 group-hover:translate-x-1 transition-all" />
    </button>
  );
}

function LoadingScreen() {
  return (
    <motion.div 
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center z-[100]"
    >
      <motion.div 
        animate={{ scale: [1, 1.1, 1], rotate: [0, 5, -5, 0] }}
        transition={{ repeat: Infinity, duration: 2 }}
        className="w-16 h-16 bg-indigo-600 rounded-2xl flex items-center justify-center mb-6 shadow-2xl shadow-indigo-500/40"
      >
        <Shield className="w-10 h-10 text-white" />
      </motion.div>
      <h2 className="text-2xl font-black tracking-tighter mb-2 italic">MARKETMAP <span className="text-indigo-500">PRO</span></h2>
      <p className="text-white/40 font-mono text-[10px] uppercase tracking-[0.4em] font-bold">Initializing Logistics Hub</p>
    </motion.div>
  );
}

// --- Marketer Menu Modals ---

function ModalWrapper({ title, onClose, children }: { title: string, onClose: () => void, children: React.ReactNode }) {
  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div 
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        className="max-w-2xl w-full bg-slate-900 border border-white/5 rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
      >
        <div className="p-6 border-b border-white/5 flex items-center justify-between">
           <h2 className="text-xl font-black italic uppercase tracking-tight text-white">{title}</h2>
           <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-xl transition-colors">
              <X className="w-5 h-5 text-slate-500" />
           </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
           {children}
        </div>
      </motion.div>
    </motion.div>
  );
}

function OrderFormModal({ onClose, onSubmit, location }: any) {
  const [customer, setCustomer] = useState('');
  const [items, setItems] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || !items) return;
    onSubmit(customer, items);
  };

  return (
    <ModalWrapper title="Intelligence Ops: Order" onClose={onClose}>
       <form onSubmit={handleSubmit} className="space-y-6">
          <div className="bg-indigo-600/5 border border-indigo-500/10 p-4 rounded-2xl mb-6">
             <div className="flex items-center gap-3 mb-2">
                <MapPin className="w-4 h-4 text-indigo-400" />
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-400">Target Coordinates</span>
             </div>
             <p className="text-[10px] font-mono text-slate-500 font-bold">
                {location?.lat.toFixed(4)}, {location?.lng.toFixed(4)}
             </p>
          </div>

          <FormGroup 
            label="Customer Identity" 
            placeholder="Enter customer name..." 
            value={customer} 
            onChange={setCustomer} 
          />
          
          <div className="space-y-1.5">
             <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block ml-1">Payload Details</label>
             <textarea 
               value={items}
               onChange={(e) => setItems(e.target.value)}
               placeholder="e.g. 50 Crates Fanta, 20 Packs Coke..."
               rows={4}
               className="w-full bg-slate-800 border border-white/5 rounded-2xl p-4 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-slate-700 text-white resize-none"
             />
          </div>

          <button 
            type="submit"
            disabled={!customer || !items}
            className="w-full bg-white text-slate-950 py-5 rounded-2xl font-black uppercase text-xs tracking-widest shadow-xl shadow-white/5 hover:bg-slate-100 active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-50"
          >
             <ShoppingCart className="w-5 h-5 fill-slate-950" />
             Finalize Transmission
          </button>
       </form>
    </ModalWrapper>
  );
}

function StatsModal({ onClose, profile, orders, assignedArea }: any) {
  const stats = [
    { label: 'Assigned Turf', value: assignedArea?.name || 'Pending...', icon: MapPin },
    { label: 'Active Targets', value: orders.length, icon: ShoppingCart },
    { label: 'Network Health', value: 'Nominal', icon: Zap },
    { label: 'Protocol Status', value: profile.status?.toUpperCase() || 'STABLE', icon: Shield },
  ];

  return (
    <ModalWrapper title="Dominance Stats" onClose={onClose}>
       <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {stats.map((s, i) => (
            <div key={i} className="bg-white/2 border border-white/5 p-5 rounded-3xl">
               <div className="w-10 h-10 bg-indigo-500/10 rounded-xl flex items-center justify-center mb-4">
                  <s.icon className="w-5 h-5 text-indigo-400" />
               </div>
               <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest mb-1">{s.label}</p>
               <p className="text-xl font-black text-white italic">{s.value}</p>
            </div>
          ))}
       </div>
       <div className="mt-8 bg-indigo-600 rounded-2xl p-6">
          <p className="text-[10px] font-black uppercase text-indigo-200 tracking-widest mb-2">Performance Quotient</p>
          <div className="flex items-center gap-4">
             <div className="flex-1 h-3 bg-indigo-900 rounded-full overflow-hidden">
                <div className="h-full bg-white w-3/4" />
             </div>
             <span className="text-white font-black italic text-lg">75%</span>
          </div>
       </div>
    </ModalWrapper>
  );
}

function OrderVaultModal({ onClose, profile }: any) {
  const [history, setHistory] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile.assignedAreaId) {
      const fetchHistory = async () => {
        const { data } = await supabase
          .from('orders')
          .select('*')
          .eq('area_id', profile.assignedAreaId)
          .limit(10);
        
        if (data) {
          setHistory(data.map(o => ({
            id: o.id,
            userId: o.user_id,
            areaId: o.area_id,
            customerName: o.customer_name,
            note: o.order_details,
            status: o.status,
            createdAt: { toDate: () => new Date(o.timestamp) } as any,
            location: o.location
          } as any)));
        }
        setLoading(false);
      };

      fetchHistory();
      
      const channel = supabase
        .channel(`vault-${profile.assignedAreaId}`)
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'orders', 
          filter: `area_id=eq.${profile.assignedAreaId}` 
        }, fetchHistory)
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [profile.assignedAreaId]);

  return (
    <ModalWrapper title="Order Vault" onClose={onClose}>
       {loading ? (
         <div className="py-20 flex justify-center text-indigo-400">
            <Zap className="w-10 h-10 animate-pulse" />
         </div>
       ) : history.length === 0 ? (
         <div className="py-20 text-center border-2 border-dashed border-white/5 rounded-[2rem]">
            <ShoppingCart className="w-12 h-12 text-slate-800 mx-auto mb-4" />
            <h3 className="text-slate-500 font-bold uppercase tracking-widest">No previous intel recovered.</h3>
         </div>
       ) : (
         <div className="space-y-4">
            {history.map(order => (
               <div key={order.id} className="bg-white/2 border border-white/5 p-4 rounded-2xl flex items-center justify-between">
                  <div className="flex items-center gap-4">
                     <div className="w-10 h-10 bg-slate-800 rounded-xl flex items-center justify-center font-black text-xs text-slate-500 italic">
                        #{order.id.slice(-4)}
                     </div>
                     <div>
                        <h4 className="text-sm font-black italic uppercase text-white">{order.customerName}</h4>
                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">{order.type}</p>
                     </div>
                  </div>
                  <div className={cn(
                    "px-3 py-1 rounded-full text-[8px] font-black uppercase italic border",
                    order.status === 'completed' ? "bg-green-500/10 border-green-500/20 text-green-500" : "bg-indigo-500/10 border-indigo-500/20 text-indigo-400"
                  )}>
                     {order.status}
                  </div>
               </div>
            ))}
         </div>
       )}
    </ModalWrapper>
  );
}

function SecurityModal({ onClose, profile, assignedArea }: any) {
  return (
    <ModalWrapper title="Security Protocol" onClose={onClose}>
       <div className="space-y-6">
          <div className={cn(
            "p-8 rounded-3xl border-2 flex flex-col items-center text-center",
            profile.isInside !== false ? "bg-green-500/10 border-green-500/20" : "bg-red-500/10 border-red-500/20"
          )}>
             <div className={cn(
               "w-20 h-20 rounded-full flex items-center justify-center mb-6",
               profile.isInside !== false ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-500"
             )}>
                <Shield className="w-10 h-10" />
             </div>
             <h3 className="text-2xl font-black italic uppercase tracking-tight text-white mb-2">
                {profile.isInside !== false ? "System Nominal" : "Security Breach"}
             </h3>
             <p className="text-slate-500 text-[10px] font-bold uppercase tracking-[0.2em]">
                {profile.isInside !== false ? "You are currently within assigned boundaries." : "IMMEDIATE ACTION REQUIRED: EXIT DETECTED."}
             </p>
          </div>

          <div className="bg-white/2 border border-white/5 rounded-3xl p-6">
             <h4 className="text-[10px] font-black uppercase text-indigo-400 tracking-widest mb-4">Assigned Geofence</h4>
             <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400">Sector ID</span>
                <span className="text-xs font-mono font-bold text-white uppercase">{assignedArea?.id?.slice(0, 8) || '---'}</span>
             </div>
             <div className="h-px bg-white/5 my-4" />
             <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400">Node Sensitivity</span>
                <span className="text-xs font-bold text-white uppercase italic">High-Fidelity</span>
             </div>
          </div>
       </div>
    </ModalWrapper>
  );
}

function SettingsModal({ onClose }: any) {
  const { theme, setTheme } = useTheme();

  return (
    <ModalWrapper title="Ops Settings" onClose={onClose}>
       <div className="space-y-8">
          <div className="bg-white/2 border border-white/5 rounded-3xl p-6">
             <h4 className="text-[10px] font-black uppercase text-indigo-400 tracking-widest mb-6 italic">Interface Protocol (Theme)</h4>
             <div className="grid grid-cols-3 gap-3">
                <ThemeBtn active={theme === 'light'} icon={Sun} label="Light" onClick={() => setTheme('light')} />
                <ThemeBtn active={theme === 'dark'} icon={Moon} label="Dark" onClick={() => setTheme('dark')} />
                <ThemeBtn active={theme === 'system'} icon={Monitor} label="System" onClick={() => setTheme('system')} />
             </div>
          </div>

          <div className="bg-white/2 border border-white/5 rounded-3xl p-6">
             <h4 className="text-[10px] font-black uppercase text-indigo-400 tracking-widest mb-4 italic">Signal Integrity</h4>
             <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-bold text-slate-400">GPS Uplink</span>
                <span className="text-green-500 text-[10px] font-black uppercase italic tracking-widest animate-pulse">Connected</span>
             </div>
             <button className="w-full bg-white/5 border border-white/10 text-white font-black uppercase text-[10px] py-4 rounded-2xl hover:bg-white/10 transition-colors">
                Recalibrate Hardware
             </button>
          </div>
       </div>
    </ModalWrapper>
  );
}

function ThemeBtn({ active, icon: Icon, label, onClick }: any) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-3 p-4 rounded-2xl border transition-all cursor-pointer group",
        active ? "bg-indigo-600 border-indigo-500 shadow-xl shadow-indigo-600/20" : "bg-white/2 border-white/5 hover:border-white/20"
      )}
    >
       <Icon className={cn("w-5 h-5", active ? "text-white" : "text-slate-500 group-hover:text-indigo-400")} />
       <span className={cn("text-[8px] font-black uppercase tracking-[0.2em]", active ? "text-indigo-100" : "text-slate-600 group-hover:text-slate-400")}>
          {label}
       </span>
    </button>
  );
}


