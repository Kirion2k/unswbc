import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TrainingToast from './TrainingToast';

beforeEach(() => { jest.useFakeTimers(); sessionStorage.clear(); });
afterEach(() => { cleanup(); jest.useRealTimers(); });

function viewport(mobile) {
  window.matchMedia = jest.fn().mockReturnValue({ matches: mobile, addEventListener: jest.fn(), removeEventListener: jest.fn(), addListener: jest.fn(), removeListener: jest.fn() });
}

test('does not show the training popup on mobile', () => {
  viewport(true);
  render(<MemoryRouter><TrainingToast /></MemoryRouter>);
  act(() => jest.advanceTimersByTime(5000));
  expect(screen.queryByRole('link')).toBeNull();
});

test('links to training and remembers dismissal on desktop', async () => {
  viewport(false);
  render(<MemoryRouter><TrainingToast /></MemoryRouter>);
  act(() => jest.advanceTimersByTime(5000));
  const link = screen.getByRole('link', { name: /Friday training/ });
  expect(link.getAttribute('href')).toBe('/trainings');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Dismiss training/ }));
  });
  expect(sessionStorage.getItem('trainingToastDismissed')).toBe('1');
});
