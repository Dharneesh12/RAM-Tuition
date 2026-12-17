import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, ToastProvider, ThemeProvider, useAuth } from './lib/context.jsx';
import { Toasts, Skeleton } from './ui/kit.jsx';
import Layout from './ui/Layout.jsx';
import Login from './pages/Login.jsx';
import { ForcePasswordChange, AccountPage } from './pages/Account.jsx';
import NotFound from './pages/NotFound.jsx';

// Route-level code splitting keeps the first load small on mobile networks.
const D = {
  Dashboard: lazy(() => import('./pages/director/Dashboard.jsx')),
  Students: lazy(() => import('./pages/director/Students.jsx')),
  StudentForm: lazy(() => import('./pages/director/StudentForm.jsx')),
  StudentDetail: lazy(() => import('./pages/director/StudentDetail.jsx')),
  Staff: lazy(() => import('./pages/director/Staff.jsx')),
  StaffForm: lazy(() => import('./pages/director/StaffForm.jsx')),
  StaffDetail: lazy(() => import('./pages/director/StaffDetail.jsx')),
  Fees: lazy(() => import('./pages/director/Fees.jsx')),
  HR: lazy(() => import('./pages/director/HR.jsx')),
  Audit: lazy(() => import('./pages/director/Audit.jsx')),
  Settings: lazy(() => import('./pages/director/Settings.jsx')),
};
const S = {
  Schedule: lazy(() => import('./pages/shared/Schedule.jsx')),
  Attendance: lazy(() => import('./pages/shared/Attendance.jsx')),
  Roster: lazy(() => import('./pages/shared/Roster.jsx')),
  Tests: lazy(() => import('./pages/shared/Tests.jsx')),
  TestDetail: lazy(() => import('./pages/shared/TestDetail.jsx')),
  Assignments: lazy(() => import('./pages/shared/Assignments.jsx')),
  AssignmentDetail: lazy(() => import('./pages/shared/AssignmentDetail.jsx')),
  Notices: lazy(() => import('./pages/shared/Notices.jsx')),
  WorkLogs: lazy(() => import('./pages/shared/WorkLogs.jsx')),
};
const T = {
  Dashboard: lazy(() => import('./pages/staff/Dashboard.jsx')),
  Students: lazy(() => import('./pages/staff/StudentReports.jsx')),
  StudentReport: lazy(() => import('./pages/staff/StudentReportPage.jsx')),
};
const P = {
  Dashboard: lazy(() => import('./pages/student/Dashboard.jsx')),
  Section: lazy(() => import('./pages/student/Section.jsx')),
};

// Plain function (not a component/hook): returns the route tree for a role.
function roleRoutes(user) {
  if (user.role === 'director') {
    return (
      <Route element={<Layout />}>
        <Route index element={<D.Dashboard />} />
        <Route path="students" element={<D.Students />} />
        <Route path="students/new" element={<D.StudentForm />} />
        <Route path="students/:id" element={<D.StudentDetail />} />
        <Route path="students/:id/edit" element={<D.StudentForm />} />
        <Route path="staff" element={<D.Staff />} />
        <Route path="staff/new" element={<D.StaffForm />} />
        <Route path="staff/:id" element={<D.StaffDetail />} />
        <Route path="staff/:id/edit" element={<D.StaffForm />} />
        <Route path="schedule" element={<S.Schedule />} />
        <Route path="attendance" element={<S.Attendance />} />
        <Route path="attendance/:sessionId" element={<S.Roster />} />
        <Route path="tests" element={<S.Tests />} />
        <Route path="tests/:id" element={<S.TestDetail />} />
        <Route path="assignments" element={<S.Assignments />} />
        <Route path="assignments/:id" element={<S.AssignmentDetail />} />
        <Route path="notices" element={<S.Notices />} />
        <Route path="work-logs" element={<S.WorkLogs />} />
        <Route path="fees" element={<D.Fees />} />
        <Route path="hr" element={<D.HR />} />
        <Route path="audit" element={<D.Audit />} />
        <Route path="settings" element={<D.Settings />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    );
  }
  if (user.role === 'staff') {
    return (
      <Route element={<Layout />}>
        <Route index element={<T.Dashboard />} />
        <Route path="schedule" element={<S.Schedule />} />
        <Route path="attendance" element={<S.Attendance />} />
        <Route path="attendance/:sessionId" element={<S.Roster />} />
        <Route path="tests" element={<S.Tests />} />
        <Route path="tests/:id" element={<S.TestDetail />} />
        <Route path="assignments" element={<S.Assignments />} />
        <Route path="assignments/:id" element={<S.AssignmentDetail />} />
        <Route path="students" element={<T.Students />} />
        <Route path="students/:id" element={<T.StudentReport />} />
        <Route path="notices" element={<S.Notices />} />
        <Route path="work-logs" element={<S.WorkLogs />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    );
  }
  return (
    <Route element={<Layout />}>
      <Route index element={<P.Dashboard />} />
      <Route path="attendance" element={<P.Section section="attendance" />} />
      <Route path="tests" element={<P.Section section="tests" />} />
      <Route path="assignments" element={<P.Section section="assignments" />} />
      <Route path="notices" element={<S.Notices />} />
      <Route path="account" element={<AccountPage />} />
      <Route path="*" element={<NotFound />} />
    </Route>
  );
}

function Gate() {
  const { status, user } = useAuth();
  if (status === 'loading') {
    return <div className="center-screen"><div style={{ width: 260 }}><Skeleton rows={3} /></div></div>;
  }
  if (status === 'anon') {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (user.mustChangePassword) return <ForcePasswordChange />;
  return (
    <Suspense fallback={<div className="content"><Skeleton rows={5} /></div>}>
      <Routes>
        <Route path="/login" element={<Navigate to="/" replace />} />
        {roleRoutes(user)}
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider render={(toasts, dismiss) => <Toasts toasts={toasts} dismiss={dismiss} />}>
        <AuthProvider>
          <BrowserRouter>
            <Gate />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
