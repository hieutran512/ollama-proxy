import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ModelOptionEditor } from '../src/components/ModelOptionEditor';
import type { ModelRules } from '../src/types/domain';

const presets = [4096, 8192, 16384, 32768];

describe('ModelOptionEditor', () => {
  it('renders ignore checkbox toggle', () => {
    const onChange = vi.fn();
    const rules: ModelRules = { ignore: ['seed'], overwrite: {} };
    render(<ModelOptionEditor rules={rules} onChange={onChange} numCtxPresets={presets} />);
    const seedRow = screen.getByText('seed').closest('tr')!;
    const ignoreCheckbox = seedRow.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(ignoreCheckbox.checked).toBe(true);
    fireEvent.click(ignoreCheckbox);
    expect(onChange).toHaveBeenCalledWith({ ignore: [], overwrite: {} });
  });

  it('writes overwrite for num_ctx via the preset dropdown', () => {
    const onChange = vi.fn();
    const rules: ModelRules = { ignore: [], overwrite: {} };
    render(<ModelOptionEditor rules={rules} onChange={onChange} numCtxPresets={presets} />);
    const ctxRow = screen.getByText('num_ctx').closest('tr')!;
    const select = ctxRow.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: '16384' } });
    expect(onChange).toHaveBeenCalledWith({ ignore: [], overwrite: { num_ctx: 16384 } });
  });

  it('parses temperature as a float', () => {
    const onChange = vi.fn();
    const rules: ModelRules = { ignore: [], overwrite: {} };
    render(<ModelOptionEditor rules={rules} onChange={onChange} numCtxPresets={presets} />);
    const tempRow = screen.getByText('temperature').closest('tr')!;
    const input = tempRow.querySelector('input:not([type="checkbox"])') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '0.7' } });
    expect(onChange).toHaveBeenCalledWith({ ignore: [], overwrite: { temperature: 0.7 } });
  });

  it('clears overwrite on empty string', () => {
    const onChange = vi.fn();
    const rules: ModelRules = { ignore: [], overwrite: { temperature: 0.9 } };
    render(<ModelOptionEditor rules={rules} onChange={onChange} numCtxPresets={presets} />);
    const tempRow = screen.getByText('temperature').closest('tr')!;
    const input = tempRow.querySelector('input:not([type="checkbox"])') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith({ ignore: [], overwrite: {} });
  });
});
