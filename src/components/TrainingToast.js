import React, { useState, useEffect } from 'react';
import { Box, IconButton, Typography, useMediaQuery } from '@mui/material';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import SportsTennisIcon from '@mui/icons-material/SportsTennis';

export default function TrainingToast() {
  const [visible, setVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  const mobile = useMediaQuery('(max-width: 767px), (hover: none) and (pointer: coarse)', { noSsr: true });
  const onAdmin = useLocation().pathname.startsWith('/admin');

  useEffect(() => {
    if (mobile || sessionStorage.getItem('trainingToastDismissed')) return;
    const timer = setTimeout(() => setVisible(true), 3500);
    return () => clearTimeout(timer);
  }, [mobile]);

  const dismiss = () => {
    setVisible(false);
    sessionStorage.setItem('trainingToastDismissed', '1');
  };

  return (
    <AnimatePresence>
      {visible && !mobile && !onAdmin && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.22 }}
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1100,
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              bgcolor: 'var(--club-glass)',
              backgroundImage: 'var(--club-glass-sheen)',
              backdropFilter: 'blur(20px)',
              border: '1px solid var(--club-glass-stroke)',
              boxShadow: 'var(--club-glass-shadow)',
              borderRadius: '1.25rem',
              maxWidth: 'calc(100vw - 40px)',
            }}
          >
            <Box
              component={RouterLink}
              to="/trainings"
              onClick={dismiss}
              sx={{
                display: 'flex',
                gap: 1.25,
                p: 2,
                pr: 1,
                borderRadius: 'inherit',
                color: 'var(--club-accent)',
                textDecoration: 'none',
                '&:hover strong, &:focus-visible strong': { textDecoration: 'underline' },
              }}
            >
              <SportsTennisIcon sx={{ fontSize: 18, mt: 0.25 }} />
              <Box>
                <Typography component="strong" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: '0.94rem', fontWeight: 800 }}>
                  Friday training
                  <ArrowForwardIcon sx={{ fontSize: 16 }} />
                </Typography>
                <Typography sx={{ mt: 0.25, fontSize: '0.8125rem', lineHeight: 1.55, color: 'var(--club-muted)' }}>
                  Coached sessions · 2–4 pm<br />
                  UNSW FAC Level 1 · $25 per person
                </Typography>
              </Box>
            </Box>
            <IconButton
              onClick={dismiss}
              aria-label="Dismiss training announcement"
              sx={{ mt: 1, mr: 1, color: 'var(--club-muted)' }}
            >
              <CloseIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Box>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
