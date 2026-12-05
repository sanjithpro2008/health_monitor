import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import AppLayout from '@/components/AppLayout';
import { Spinner } from '@/components/ui';
import { AuthProvider, ROLE_HOME, useAuth } from '@/context/AuthContext';
import AdminPage from '@/pages/AdminPage';
import AmbulancePage from '@/pages/AmbulancePage';
import DashboardPage from '@/pages/DashboardPage';
import AlertsPanel from '@/components/AlertsPanel';
import DoctorPage from '@/pages/DoctorPage';
import ReferralsPage from '@/pages/ReferralsPage';
import HospitalIncomingPage from '@/pages/HospitalIncomingPage';
import HospitalOverviewPage from '@/pages/HospitalOverviewPage';
import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/LoginPage';
import MonitoringPage from '@/pages/MonitoringPage';
import PatientDetailPage from '@/pages/PatientDetailPage';
import PatientsPage from '@/pages/PatientsPage';
import QueuePage from '@/pages/QueuePage';
import RegisterPage from '@/pages/RegisterPage';
import TransferDetailPage from '@/pages/TransferDetailPage';
import TransferPage from '@/pages/TransferPage';
import type { Role } from '@/types';

/** Frontend route guard. The backend enforces the same roles on every API call. */
function RequireRole({ role }: { role: Role }) {
  const { user, checking } = useAuth();
  const location = useLocation();
  if (checking) return <Spinner label="Checking your session" />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (user.role !== role) return <Navigate to={ROLE_HOME[user.role]} replace />;
  return <Outlet />;
}

function HomeRedirect() {
  const { user, checking } = useAuth();
  if (checking) return <Spinner label="Checking your session" />;
  return <Navigate to={user ? ROLE_HOME[user.role] : '/login'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />

          <Route path="/clinic" element={<RequireRole role="clinic" />}>
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="monitoring" element={<MonitoringPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="patients" element={<PatientsPage />} />
              <Route path="patients/:id" element={<PatientDetailPage backTo="/clinic/patients" />} />
              <Route path="transfer" element={<TransferPage />} />
              <Route path="alerts" element={<AlertsPanel />} />
              <Route path="referrals" element={<ReferralsPage />} />
            </Route>
          </Route>

          <Route path="/ambulance" element={<RequireRole role="ambulance" />}>
            <Route element={<AppLayout />}>
              <Route index element={<AmbulancePage />} />
            </Route>
          </Route>

          <Route path="/hospital" element={<RequireRole role="hospital" />}>
            <Route element={<AppLayout />}>
              <Route index element={<HospitalOverviewPage />} />
              <Route path="incoming" element={<HospitalIncomingPage />} />
              <Route path="incoming/:id" element={<TransferDetailPage />} />
              <Route path="queue" element={<QueuePage />} />
              <Route path="referrals" element={<ReferralsPage />} />
              <Route path="patients/:id" element={<PatientDetailPage backTo="/hospital/incoming" />} />
            </Route>
          </Route>

          <Route path="/doctor" element={<RequireRole role="doctor" />}>
            <Route element={<AppLayout />}>
              <Route index element={<DoctorPage tab="overview" />} />
              <Route path="patients" element={<DoctorPage tab="patients" />} />
              <Route path="queue" element={<DoctorPage tab="queue" />} />
              <Route path="referrals" element={<ReferralsPage />} />
            </Route>
          </Route>

          <Route path="/admin" element={<RequireRole role="admin" />}>
            <Route element={<AppLayout />}>
              <Route index element={<AdminPage tab="overview" />} />
              <Route path="users" element={<AdminPage tab="users" />} />
              <Route path="devices" element={<AdminPage tab="devices" />} />
              <Route path="logs" element={<AdminPage tab="logs" />} />
            </Route>
          </Route>

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
