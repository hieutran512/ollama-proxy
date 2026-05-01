import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAppStore } from '../src/state/store';
import { ProxyPage } from '../src/pages/Proxy';

const baseConfig = {
  proxy: {
    port: 11435,
    host: '0.0.0.0',
    parallel: 1,
    https: { enabled: false, certPath: '', keyPath: '' },
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    proxiedEndpoints: ['/api/generate', '/api/chat'],
    metricsRetentionHours: 24,
    maxRequestBodyBytes: 1048576,
  },
  models: { '*': { ignore: [], overwrite: {} } },
  numCtxPresets: [4096, 8192],
};

describe('Proxy page proxied-endpoints checkbox list', () => {
  it('renders one checkbox per known endpoint, pre-checking saved entries', () => {
    useAppStore.setState({
      authStatus: 'authenticated',
      user: { id: 'u', username: 'admin', createdAt: 0 },
      config: baseConfig as never,
    });
    render(<ProxyPage />);
    const generate = screen.getByText(/POST \/api\/generate/);
    const generateCheckbox = generate.closest('label')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(generateCheckbox.checked).toBe(true);

    const tagsLabel = screen.getByText(/GET \/api\/tags/);
    const tagsCheckbox = tagsLabel.closest('label')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(tagsCheckbox.checked).toBe(false);
  });

  it('toggling a checkbox updates the draft (visible immediately on the next render)', () => {
    useAppStore.setState({
      authStatus: 'authenticated',
      user: { id: 'u', username: 'admin', createdAt: 0 },
      config: baseConfig as never,
    });
    render(<ProxyPage />);
    const tagsLabel = screen.getByText(/GET \/api\/tags/);
    const tagsCheckbox = tagsLabel.closest('label')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(tagsCheckbox);
    expect(tagsCheckbox.checked).toBe(true);
  });
});
