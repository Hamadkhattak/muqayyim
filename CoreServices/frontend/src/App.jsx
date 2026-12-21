import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import AdminRoute from './components/AdminRoute.jsx';

// JobSeeker pages (existing — unchanged)
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import ResetPasswordPage from './pages/ResetPasswordPage.jsx';
import VerifyEmailPage from './pages/VerifyEmailPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import CVParsingPage from './pages/CVParsingPage.jsx';
import ProfileBuilderPage from './pages/ProfileBuilderPage.jsx';
import ViewProfilePage from './pages/ViewProfilePage.jsx';
import CVGeneratorPage from './pages/CVGeneratorPage.jsx';
import CareerMatchesPage from './pages/CareerMatchesPage.jsx';
import LearningPathsPage from './pages/LearningPathsPage.jsx';
import LearningPathPage from './pages/learning/LearningPathPage.jsx';
import CareerReadinessPage from './pages/readiness/CareerReadinessPage.jsx';
import SkillVerificationPage from './pages/skillVerification/SkillVerificationPage.jsx';
import QuizPage from './pages/skillVerification/QuizPage.jsx';
import InterviewPage from './pages/interview/InterviewPage.jsx';
import InterviewRoomPage from './pages/interview/InterviewRoomPage.jsx';
import InterviewReportPage from './pages/interview/InterviewReportPage.jsx';

// Admin pages
import AdminDashboardPage from './pages/admin/AdminDashboardPage.jsx';
import AdminUsersPage from './pages/admin/AdminUsersPage.jsx';
import AdminSystemPage from './pages/admin/AdminSystemPage.jsx';
import AdminLogsPage from './pages/admin/AdminLogsPage.jsx';
import AdminTaxonomyPage from './pages/admin/AdminTaxonomyPage.jsx';
import AdminAiUsagePage from './pages/admin/AdminAiUsagePage.jsx';
import AdminConfigPage from './pages/admin/AdminConfigPage.jsx';
import AdminInterviewsPage from './pages/admin/AdminInterviewsPage.jsx';

export default function App() {
  const { isAuthenticated, user } = useAuth();

  // After login, admins go to /admin/dashboard; job seekers go to /dashboard
  const homeRoute = user?.role === 'Admin' ? '/admin/dashboard' : '/dashboard';

  return (
    <Routes>
      {/* ── Public routes ──────────────────────────────────────────────── */}
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to={homeRoute} replace /> : <LoginPage />}
      />
      <Route
        path="/register"
        element={isAuthenticated ? <Navigate to={homeRoute} replace /> : <RegisterPage />}
      />
      <Route
        path="/verify-email"
        element={isAuthenticated ? <Navigate to={homeRoute} replace /> : <VerifyEmailPage />}
      />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />

      {/* ── JobSeeker protected routes ─────────────────────────────────── */}
      {/* If an admin somehow lands here, bounce them to admin dashboard   */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <DashboardPage />}
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <ProfilePage />}
          </ProtectedRoute>
        }
      />
      <Route
        path="/cv-parsing"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <CVParsingPage />}
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile-builder"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <ProfileBuilderPage />}
          </ProtectedRoute>
        }
      />
      <Route
        path="/view-profile"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <ViewProfilePage />}
          </ProtectedRoute>
        }
      />

      {/* Module 5 — Semantic Career Matching */}
      <Route
        path="/career-matches"
        element={
          <ProtectedRoute>
            {user?.role === 'Admin'
              ? <Navigate to="/admin/dashboard" replace />
              : <CareerMatchesPage />}
          </ProtectedRoute>
        }
      />
      <Route path="/learning-paths" element={<ProtectedRoute><LearningPathsPage /></ProtectedRoute>} />
      <Route path="/learning-paths/:id" element={<ProtectedRoute><LearningPathPage /></ProtectedRoute>} />
      <Route path="/career-readiness" element={<ProtectedRoute><CareerReadinessPage /></ProtectedRoute>} />
      {/* Module 7 — Skill Verification */}
      <Route path="/skill-verification" element={<ProtectedRoute><SkillVerificationPage /></ProtectedRoute>} />
      <Route path="/skill-verification/quiz/:id" element={<ProtectedRoute><QuizPage /></ProtectedRoute>} />
      <Route path="/interview" element={<ProtectedRoute><InterviewPage /></ProtectedRoute>} />
      <Route path="/interview/session/:id" element={<ProtectedRoute><InterviewRoomPage /></ProtectedRoute>} />
      <Route path="/interview/report/:id" element={<ProtectedRoute><InterviewReportPage /></ProtectedRoute>} />

      {/* Module 4 — CV Generator (new CV, or reopen a saved one by id) */}
      {['/cv-generator', '/cv-generator/:id'].map((path) => (
        <Route
          key={path}
          path={path}
          element={
            <ProtectedRoute>
              {user?.role === 'Admin'
                ? <Navigate to="/admin/dashboard" replace />
                : <CVGeneratorPage />}
            </ProtectedRoute>
          }
        />
      ))}

      {/* ── Admin protected routes ─────────────────────────────────────── */}
      <Route
        path="/admin/dashboard"
        element={
          <AdminRoute>
            <AdminDashboardPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/users"
        element={
          <AdminRoute>
            <AdminUsersPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/system"
        element={
          <AdminRoute>
            <AdminSystemPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/logs"
        element={
          <AdminRoute>
            <AdminLogsPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/professions"
        element={
          <AdminRoute>
            <AdminTaxonomyPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/ai-usage"
        element={
          <AdminRoute>
            <AdminAiUsagePage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/config"
        element={
          <AdminRoute>
            <AdminConfigPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/interviews"
        element={
          <AdminRoute>
            <AdminInterviewsPage />
          </AdminRoute>
        }
      />

      {/* ── Default & catch-all ────────────────────────────────────────── */}
      <Route
        path="/"
        element={<Navigate to={isAuthenticated ? homeRoute : '/login'} replace />}
      />
      <Route
        path="*"
        element={<Navigate to={isAuthenticated ? homeRoute : '/login'} replace />}
      />
    </Routes>
  );
}
