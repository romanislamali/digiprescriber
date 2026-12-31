import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it.each([
    ['ready', () => Promise.resolve(new Response(null, { status: 200 })), /are ready/],
    ['a 503', () => Promise.resolve(new Response(null, { status: 503 })), /unavailable/],
    ['a network failure', () => Promise.reject(new TypeError('failed')), /unavailable/],
  ])('shows the API status for %s', async (_name, fetchStub, expected) => {
    vi.stubGlobal('fetch', vi.fn(fetchStub));
    render(<App />);
    expect(await screen.findByText(expected)).toBeTruthy();
  });
});
