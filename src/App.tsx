import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import IdleTimeout from './components/IdleTimeout';
import Layout from './components/Layout';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import PendingApproval from './pages/PendingApproval';
import SetPassword from './pages/SetPassword';
import Dashboard from './pages/Dashboard';
import ScoreInput from './pages/ScoreInput';
import StudentsList from './pages/StudentsList';
import StudentProfile from './pages/StudentProfile';
import Reports from './pages/Reports';
import MeritList from './pages/MeritList';
import StudentProgress from './pages/StudentProgress';
import AdminSubjects from './pages/admin/AdminSubjects';
import AdminLevels from './pages/admin/AdminLevels';
import AdminClasses from './pages/admin/AdminClasses';
import AdminResults from './pages/admin/AdminResults';
import AdminTeachers from './pages/admin/AdminTeachers';
import MessageParents from './pages/admin/MessageParents';
import SuperAdminDashboard from './pages/superadmin/SuperAdminDashboard';

export function AdminRoute({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-sm text-gray-400">Loading admin...</p>
      </div>
    );
  }

  // SECURITY FIX: If no profile, redirect to login instead of hanging
  if (!profile) {
    return <Navigate to="/login" replace />;
  }

  if (profile.role !== 'admin' && profile.role !== 'super_admin') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function SuperAdminRoute({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // SECURITY FIX: Explicitly deny if profile is missing OR role is not super_admin.
  if (!profile || profile.role !== 'super_admin') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function ProtectedRoutes() {
  const { user, profile, loading, isPasswordRecovery } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-400">Loading SANA OS...</p>
        </div>
      </div>
    );
  }

  if (isPasswordRecovery) {
    return <Navigate to="/reset-password" replace />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // SECURITY FIX: If profile fails to load, redirect to login instead of hanging
  if (!profile) {
    return <Navigate to="/login" replace />;
  }

  if (profile.must_change_password) {
    return <SetPassword />;
  }

  if (
    profile.role === 'admin' &&
    (profile.approval_status === 'pending' || profile.approval_status === 'rejected')
  ) {
    return <PendingApproval />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/scores" element={<ScoreInput />} />
        <Route path="/students" element={<StudentsList />} />
        <Route path="/students/:id" element={<StudentProfile />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/progress" element={<StudentProgress />} />
        <Route path="/merit-list" element={<MeritList />} />

        <Route
          path="/admin/results"
          element={
            <AdminRoute>
              <AdminResults />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/teachers"
          element={
            <AdminRoute>
              <AdminTeachers />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/messages"
          element={
            <AdminRoute>
              <MessageParents />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/subjects"
          element={
            <AdminRoute>
              <AdminSubjects />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/levels"
          element={
            <AdminRoute>
              <AdminLevels />
            </AdminRoute>
          }
        />
        <Route
          path="/admin/classes"
          element={
            <AdminRoute>
              <AdminClasses />
            </AdminRoute>
          }
        />

        <Route
          path="/superadmin"
          element={
            <SuperAdminRoute>
              <SuperAdminDashboard />
            </SuperAdminRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, profile, loading, isPasswordRecovery } = useAuth();
  if (loading) return null;
  if (isPasswordRecovery) return <Navigate to="/reset-password" replace />;
  // Only bounce to the app once the profile has loaded. ProtectedRoutes
  // sends a user without a profile back to /login, so redirecting on
  // `user` alone loops /login -> / -> /login (Maximum update depth).
  if (user && profile) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <Login />
              </PublicRoute>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <PublicRoute>
                <ForgotPassword />
              </PublicRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
        <IdleTimeout />
      </AuthProvider>
    </BrowserRouter>
  );
}
