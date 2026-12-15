import CommitteeShowcase from '../components/CommitteeShowcase';
import PageContentSurface from '../components/PageContentSurface';
import React from 'react'
import { Avatar, Box, CardContent, Container, Grid, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router-dom'
import PageHero from '../components/PageHero'
import SectionHeading from '../components/SectionHeading'
import ScrollReveal from '../components/ScrollReveal'
import TiltCard from '../components/TiltCard'
import MagneticButton from '../components/MagneticButton'

function MeetTheTeamPage() {
  const executives = [
    { name: 'Muyi M', position: 'President' },
    { name: 'Chris Y', position: 'Vice President' },
    { name: 'Amanda C', position: 'Treasurer' },
    { name: 'Charchit B', position: 'Secretary' },
    { name: 'Ray Z', position: 'Grievance Officer' },
    { name: 'Imtiaz S', position: 'Arc Delegate' },
  ]

  return (
    <Box sx={{ bgcolor: 'var(--club-canvas)' }}>
      <PageHero
        imageSrc="/optimized/unsw-20.jpg"
        imageAlt="Our Team"
        title="Our"
        highlight="Team"
        subtitle="A volunteer committee keeping sessions running smoothly and the club thriving."
        imagePosition="center 30%"
      />

      <PageContentSurface>

      <Container data-page-content sx={{ py: 'var(--club-section-space)' }}>
        <ScrollReveal>
          <SectionHeading overline="Leadership" align="center" title="Executives" sx={{ mb: 'var(--club-heading-gap)' }} />
        </ScrollReveal>
        <Grid container spacing={{ xs: 2, md: 3 }} justifyContent="center">
          {executives.map(({ name, position }, index) => (
            <Grid item xs={12} sm={6} md={4} key={position}>
              <ScrollReveal delay={index * 0.05} style={{ height: '100%' }}>
                <TiltCard>
                  <Box sx={{
                    display: 'flex',
                    flexDirection: { xs: 'row', sm: 'column' },
                    alignItems: 'center',
                    textAlign: { sm: 'center' },
                    gap: 2,
                    p: { xs: 2.5, sm: 3.5 },
                  }}>
                    <Avatar
                      aria-hidden="true"
                      sx={{
                        width: 60,
                        height: 60,
                        bgcolor: 'var(--club-feature)',
                        color: 'var(--club-accent)',
                        border: '1px solid var(--club-line)',
                        fontWeight: 800,
                      }}
                    >
                      {name.split(' ').map((word) => word[0]).join('')}
                    </Avatar>
                    <Box>
                      <Typography variant="h6" component="h3" sx={{ fontWeight: 800 }}>
                        {name}
                      </Typography>
                      <Typography color="text.secondary">{position}</Typography>
                    </Box>
                  </Box>
                </TiltCard>
              </ScrollReveal>
            </Grid>
          ))}
        </Grid>
      </Container>

      <Container sx={{ pb: 'var(--club-section-space)' }}>
        <ScrollReveal>
          <SectionHeading overline="Team" align="center" title="Committee" sx={{ mb: 'var(--club-heading-gap)' }} />
        </ScrollReveal>
        <CommitteeShowcase />

        <Box sx={{ mt: 'var(--club-section-space)' }}>
          <ScrollReveal>
            <SectionHeading overline="Contact" align="center" title="Reach out to us" sx={{ mb: 'var(--club-heading-gap)' }} />
            <TiltCard sx={{ bgcolor: 'var(--club-feature)', color: 'var(--club-text)' }}>
              <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                <Grid container spacing={{ xs: 2, md: 3 }} alignItems="center">
                  <Grid item xs={12} md={8}>
                    <Typography variant="h5" sx={{ fontWeight: 900 }}>
                      Got questions for the team?
                    </Typography>
                    <Typography sx={{ mt: 1, color: 'var(--club-muted)', lineHeight: 1.85 }}>
                      Contact us here and we'll get back to you soon.
                    </Typography>
                  </Grid>
                  <Grid item xs={12} md={4} sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', md: 'flex-end' } }}>
                    <MagneticButton
                      component={RouterLink}
                      to="/contact"
                      variant="contained"
                      size="large"
                      sx={{
                        bgcolor: 'var(--club-accent)',
                        color: 'var(--club-action-ink)',
                        fontWeight: 900,
                        py: 2,
                        px: 4,
                        fontSize: '1.1rem',
                        '&:hover': { bgcolor: 'var(--club-accent-hover)' },
                      }}
                    >
                      Go to contact &rarr;
                    </MagneticButton>
                  </Grid>
                </Grid>
              </CardContent>
            </TiltCard>
          </ScrollReveal>
        </Box>
      </Container>
      </PageContentSurface>
    </Box>
  )
}

export default MeetTheTeamPage
