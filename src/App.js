import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from './components/Header';
import ScrollShuttle from './components/ScrollShuttle';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
import PageTransition from './components/PageTransition';
import HomePage from './pages/HomePage';
import AboutPage from './pages/AboutPage';
import FAQsPage from './pages/FAQsPage';
import ValuesPage from './pages/ValuesPage';
import SessionsPage from './pages/SessionsPage';
import MembershipResourcesPage from './pages/MembershipResourcesPage';
import PhotoGalleryPage from './pages/PhotoGalleryPage';
import MeetTheTeamPage from './pages/MeetTheTeamPage';
import ViewQueue from './components/ViewQueue';
import ContactPage from './pages/ContactPage';
import TrainingsPage from './pages/TrainingsPage';
// import NewsPage from './pages/NewsPage'; // Restore when the Instagram feed is available.
import TrainingToast from './components/TrainingToast';
import { trackPageView } from './observability/telemetry';
import './App.css';

const AdminPage = lazy(() => import('./pages/AdminPage'));

export function AnimatedRoutes() {
  const location = useLocation();

  useEffect(() => trackPageView(location.pathname), [location.pathname]);

  return (
    <Routes location={location} key={location.pathname}>
      <Route path="/" element={<PageTransition><HomePage /></PageTransition>} />
      <Route path="/about" element={<PageTransition><AboutPage /></PageTransition>} />
      <Route path="/faqs" element={<PageTransition><FAQsPage /></PageTransition>} />
      <Route path="/values" element={<PageTransition><ValuesPage /></PageTransition>} />
      <Route path="/sessions" element={<PageTransition><SessionsPage /></PageTransition>} />
      <Route path="/trainings" element={<PageTransition><TrainingsPage /></PageTransition>} />
      {/* <Route path="/news" element={<PageTransition><NewsPage /></PageTransition>} /> */}
      <Route path="/news" element={<Navigate to="/" replace />} />
      <Route path="/membership-resources" element={<PageTransition><MembershipResourcesPage /></PageTransition>} />
      <Route path="/photo-gallery" element={<PageTransition><PhotoGalleryPage /></PageTransition>} />
      <Route path="/meet-the-team" element={<PageTransition><MeetTheTeamPage /></PageTransition>} />
      <Route path="/view-queue" element={<ViewQueue />} />
      <Route path="/contact" element={<PageTransition><ContactPage /></PageTransition>} />
      <Route path="/admin" element={<Suspense fallback={null}><AdminPage /></Suspense>} />
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <div className="App" style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
        <Header />
        <main style={{ flex: 1, overflowX: 'clip' }}>
          <ScrollToTop />
          <AnimatedRoutes />
        </main>
        <Footer />
        <ScrollShuttle />
        <TrainingToast />
      </div>
    </Router>
  );
}

export default App;
