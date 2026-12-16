import PageContentSurface from './PageContentSurface';
import React, { useEffect, useState } from 'react';
import {
  Alert, Box, Card, CardContent, CircularProgress, Container, Link,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import PageHero from './PageHero';
import SectionHeading from './SectionHeading';
import { trackHttpError } from '../observability/telemetry';

const SHEET = 'https://docs.google.com/spreadsheets/d/1a9TLKEM79mzx6ejC3jWNTvI48dwp9oxFfQGGByDrNag';
const url = `${SHEET}/edit?gid=0#gid=0`;
// Rows from A5 down: Queue No., Court, then up to four players.
const csvUrl = `${SHEET}/gviz/tq?tqx=out:csv&gid=0&range=A5:F&headers=0`;
const REFRESH_MS = 5000;

// gviz quotes every field; handles commas and "" escapes inside names.
export function parseCsv(text) {
  return text.split(/\r?\n/).filter(Boolean).map((line) => {
    const cells = [];
    const re = /"((?:[^"]|"")*)"|([^,]*)/g;
    let m;
    while ((m = re.exec(line))) {
      cells.push((m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]).trim());
      if (re.lastIndex >= line.length) break;
      re.lastIndex++; // skip comma
    }
    return cells;
  });
}

function ViewQueue() {
  const imageSrc = "/optimized/unsw-12.jpg";
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(csvUrl, { cache: 'no-store' });
        if (!res.ok) {
          trackHttpError('queue-sheet', res.status, res.statusText);
          throw new Error(`HTTP ${res.status}`);
        }
        const data = parseCsv(await res.text()).filter((r) => r.slice(1).some(Boolean));
        if (!cancelled) { setRows(data); setError(false); }
      } catch {
        if (!cancelled) setError(true); // keep showing the last good rows
      }
    };
    // Poll only while the tab is visible; refresh immediately on return.
    const tick = () => { if (!document.hidden) load(); };
    load();
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);

  const showQueueNo = rows?.some((r) => r[0]);
  const cellSx = { textAlign: 'center', py: 1.25, px: 1, whiteSpace: 'nowrap' };

  return (
    <Box sx={{ width: '100%', overflow: 'hidden', bgcolor: 'var(--club-canvas)' }}>
      <PageHero
        imageSrc={imageSrc}
        imageAlt="UNSW Badminton Club"
        imagePosition="center 1%"
        title="View"
        highlight="Queue"
        subtitle="See the live queue during sessions. You can also open it in a new tab."
      />

      <PageContentSurface>
      <Container data-page-content maxWidth="md" sx={{ py: 'var(--club-section-space)' }}>
        <SectionHeading overline="Sessions" align="center" title="Queueing system" sx={{ mb: 5 }} />
        <Card>
          <CardContent sx={{ p: { xs: 2, md: 4 } }}>
            <Typography sx={{ color: 'text.secondary', textAlign: 'center', mb: 1 }}>
              Come up to the table to put your name into the queue after the end of your game.
            </Typography>
            <Typography sx={{ color: 'text.secondary', textAlign: 'center', mb: 3, fontSize: '0.875rem' }}>
              Updates live ·{' '}
              <Link href={url} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontWeight: 800, color: 'var(--club-accent)' }}>
                Open the sheet
              </Link>
            </Typography>

            {error && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                Couldn't refresh the queue. {rows ? 'Showing the last update.' : 'Try opening the sheet instead.'}
              </Alert>
            )}

            {!rows && !error && (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                <CircularProgress aria-label="Loading queue" />
              </Box>
            )}

            {rows && rows.length === 0 && (
              <Typography sx={{ textAlign: 'center', py: 6, color: 'text.secondary' }}>
                The queue is empty.
              </Typography>
            )}

            {rows && rows.length > 0 && (
              <TableContainer sx={{ maxHeight: '70dvh', border: 1, borderColor: 'divider', borderRadius: 3 }}>
                <Table stickyHeader size="small" aria-label="Court queue">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ ...cellSx, fontWeight: 800 }}>{showQueueNo ? 'Queue No.' : '#'}</TableCell>
                      <TableCell sx={{ ...cellSx, fontWeight: 800 }}>Court</TableCell>
                      <TableCell colSpan={4} sx={{ ...cellSx, fontWeight: 800 }}>Players</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r, i) => (
                      <TableRow key={i} sx={{ '&:nth-of-type(even)': { bgcolor: 'action.hover' } }}>
                        <TableCell sx={{ ...cellSx, color: 'text.secondary' }}>{showQueueNo ? r[0] : i + 1}</TableCell>
                        <TableCell sx={cellSx}>
                          {r[1] && <Box component="span" sx={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            minWidth: 32, height: 32, borderRadius: '50%', fontWeight: 800,
                            bgcolor: 'var(--club-accent)', color: '#fff',
                          }}>
                            {r[1]}
                          </Box>}
                        </TableCell>
                        {[2, 3, 4, 5].map((c) => (
                          <TableCell key={c} sx={cellSx}>{r[c] || ''}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>
      </Container>
      </PageContentSurface>
    </Box>
  );
}

export default ViewQueue;
