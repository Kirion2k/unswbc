import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { trackError } from '../observability/telemetry';

export default class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    trackError(error, 'boundary', { stack: `${error?.stack || ''}\n${info?.componentStack || ''}` });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Box role="alert" sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', textAlign: 'center', p: 3, bgcolor: 'background.default' }}>
        <Box>
          <Typography variant="h4" component="h1" gutterBottom>Something went wrong</Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>The problem has been reported. Reloading usually fixes it.</Typography>
          <Button variant="contained" onClick={() => window.location.reload()}>Reload page</Button>
        </Box>
      </Box>
    );
  }
}
