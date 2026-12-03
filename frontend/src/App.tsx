import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './hooks/useAuth'
import { ConfigProvider } from './hooks/useConfig'
import { LiveProvider } from './hooks/useLive'
import { ToastProvider } from './components/ui/Toast'
import { GuestOnly, ProtectedRoute } from './components/ProtectedRoute'
import AppLayout from './layouts/AppLayout'
import AdminLayout from './layouts/AdminLayout'
import Login from './pages/Login'
import Register from './pages/Register'
import Overview from './pages/Overview'
import GpuMonitor from './pages/GpuMonitor'
import Jobs from './pages/Jobs'
import NewJob from './pages/NewJob'
import JobDetail from './pages/JobDetail'
import Terminal from './pages/Terminal'
import Usage from './pages/Usage'
import ApiKeys from './pages/ApiKeys'
import Settings from './pages/Settings'
import AdminOverview from './pages/admin/AdminOverview'
import AdminUsers from './pages/admin/AdminUsers'
import AdminJobs from './pages/admin/AdminJobs'
import AdminSettings from './pages/admin/AdminSettings'
import AdminLogs from './pages/admin/AdminLogs'
import NotFound from './pages/NotFound'

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <ConfigProvider>
            <LiveProvider>
              <Routes>
                <Route
                  path="/login"
                  element={
                    <GuestOnly>
                      <Login />
                    </GuestOnly>
                  }
                />
                <Route
                  path="/register"
                  element={
                    <GuestOnly>
                      <Register />
                    </GuestOnly>
                  }
                />

                <Route
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Overview />} />
                  <Route path="gpu" element={<GpuMonitor />} />
                  <Route path="jobs" element={<Jobs />} />
                  <Route path="jobs/new" element={<NewJob />} />
                  <Route path="jobs/:id" element={<JobDetail />} />
                  <Route path="terminal" element={<Terminal />} />
                  <Route path="usage" element={<Usage />} />
                  <Route path="keys" element={<ApiKeys />} />
                  <Route path="settings" element={<Settings />} />
                </Route>

                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute adminOnly>
                      <AdminLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<AdminOverview />} />
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="jobs" element={<AdminJobs />} />
                  <Route path="settings" element={<AdminSettings />} />
                  <Route path="logs" element={<AdminLogs />} />
                </Route>

                <Route path="/console" element={<Navigate to="/" replace />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </LiveProvider>
          </ConfigProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
