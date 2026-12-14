import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ActionRequired from './pages/ActionRequired.jsx';
import Matrix from './pages/Matrix.jsx';
import EmployeeDetail from './pages/EmployeeDetail.jsx';
import ClientSettings from './pages/ClientSettings.jsx';
import ClientDetail from './pages/ClientDetail.jsx';
import Trainers from './pages/Trainers.jsx';
import Import from './pages/Import.jsx';
import Reports from './pages/Reports.jsx';
import AdminUsers from './pages/AdminUsers.jsx';
import Account from './pages/Account.jsx';
import Requests from './pages/Requests.jsx';
import Security from './pages/Security.jsx';
import Login from './pages/Login.jsx';
import Sessions from './pages/Sessions.jsx';
import SessionDetail from './pages/SessionDetail.jsx';
import TrainingTypes from './pages/TrainingTypes.jsx';
import TrainingTypeDetail from './pages/TrainingTypeDetail.jsx';
import Content from './pages/Content.jsx';
import ContentDeck from './pages/ContentDeck.jsx';
import PublicSignIn from './pages/PublicSignIn.jsx';
import PublicFeedback from './pages/PublicFeedback.jsx';
import PublicSessionEdit from './pages/PublicSessionEdit.jsx';
import PublicRecord from './pages/PublicRecord.jsx';
import PublicSignup from './pages/PublicSignup.jsx';
import Portal from './pages/Portal.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import { api } from './api';
import { AuthContext } from './authContext.jsx';

export default function App() {
  const location = useLocation();
  // A trainee scanning a session's QR code lands on /s/:token (sign-in) or /feedback/:token
  // (post-training feedback), a trainer's close-out email links to /session-edit/:token, and a
  // "forgot password" email link lands on /reset-password - none of these have (or need) a login,
  // so they're checked before anything else below, and never flash the Login screen first.
  const isPublicSignIn =
    location.pathname.startsWith('/s/') ||
    location.pathname.startsWith('/feedback/') ||
    location.pathname.startsWith('/session-edit/') ||
    location.pathname.startsWith('/r/') ||
    location.pathname.startsWith('/register/') ||
    location.pathname === '/portal' || location.pathname.startsWith('/portal/') ||
    location.pathname.startsWith('/reset-password');

  const [status, setStatus] = useState('loading'); // loading | signed-out | signed-in
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('user');
  const [isTrainer, setIsTrainer] = useState(false);
  // The phone-size menu drawer (2026-11-03) - closes whenever the page changes.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (isPublicSignIn) return;
    api.me()
      .then((res) => { setUsername(res.username); setFullName(res.full_name || ''); setRole(res.role || 'user'); setIsTrainer(Boolean(res.is_trainer)); setStatus('signed-in'); })
      .catch(() => setStatus('signed-out'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPublicSignIn]);

  if (isPublicSignIn) {
    return (
      <Routes>
        <Route path="/s/:token" element={<PublicSignIn />} />
        <Route path="/feedback/:token" element={<PublicFeedback />} />
        <Route path="/session-edit/:editToken" element={<PublicSessionEdit />} />
        <Route path="/r/:token" element={<PublicRecord />} />
        <Route path="/register/:token" element={<PublicSignup />} />
        <Route path="/portal" element={<Portal />} />
        <Route path="/reset-password" element={<ResetPassword />} />
      </Routes>
    );
  }

  if (status === 'loading') return null;

  if (status === 'signed-out') {
    return (
      <Login
        onLogin={(name, userRole, userFullName, userIsTrainer) => {
          setUsername(name);
          setRole(userRole || 'user');
          setFullName(userFullName || '');
          setIsTrainer(Boolean(userIsTrainer));
          setStatus('signed-in');
        }}
      />
    );
  }

  const logout = async () => {
    try { await api.logout(); } catch { /* clear client state regardless */ }
    setStatus('signed-out');
    setUsername('');
    setFullName('');
    setRole('user');
    setIsTrainer(false);
  };

  const superOnly = (page) => (role === 'super_admin' ? page : <Navigate to="/" replace />);

  return (
    <AuthContext.Provider value={{ username, fullName, role }}>
      <div className="shell">
        <Sidebar role={role} isTrainer={isTrainer} open={menuOpen} onClose={() => setMenuOpen(false)} />
        <div className="main-content">
          <TopBar username={username} fullName={fullName} role={role} onLogout={logout} onOpenMenu={() => setMenuOpen(true)} />
          <main className="app-body">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/action-required" element={<ActionRequired />} />
              <Route path="/matrix" element={<Matrix />} />
              <Route path="/employees/:employeeId" element={<EmployeeDetail />} />
              <Route path="/clients" element={<ClientSettings />} />
              <Route path="/clients/:clientId" element={<ClientDetail />} />
              <Route path="/trainers" element={<Trainers />} />
              <Route path="/sessions" element={<Sessions />} />
              <Route path="/sessions/:id" element={<SessionDetail />} />
              <Route path="/training-types" element={<TrainingTypes />} />
              <Route path="/training-types/:id" element={<TrainingTypeDetail />} />
              <Route path="/content" element={<Content />} />
              <Route path="/content/:id" element={<ContentDeck />} />
              {/* Super Admin only (Keeley's request, 2026-10-23) - anyone else typing the address lands on the Dashboard. */}
              <Route path="/import" element={superOnly(<Import />)} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/reports/:report" element={<Reports />} />
              <Route path="/admin/users" element={superOnly(<AdminUsers currentUsername={username} />)} />
              <Route path="/requests" element={superOnly(<Requests />)} />
              <Route path="/account" element={<Account username={username} />} />
              <Route path="/security" element={<Security />} />
            </Routes>
          </main>
        </div>
      </div>
    </AuthContext.Provider>
  );
}
