import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { UnreadSummarySettings } from '../components/settings/UnreadSummarySettings';
import { llmReady } from '../utils/llmProvider';

const settings = (
  over: Partial<Parameters<typeof UnreadSummarySettings>[0]['appSettings']> = {}
) => ({
  ollama_enabled: false,
  ollama_base_url: 'http://localhost:11434',
  ollama_model: '',
  ...over,
});

describe('UnreadSummarySettings', () => {
  it('says that channel messages are sent to the Ollama server', () => {
    render(<UnreadSummarySettings appSettings={settings()} onSaveAppSettings={vi.fn()} />);

    expect(screen.getByText(/channel messages are sent to that server/)).toBeInTheDocument();
  });

  it('saves the switch', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<UnreadSummarySettings appSettings={settings()} onSaveAppSettings={onSave} />);

    fireEvent.click(screen.getByLabelText('Summarize unread messages when opening a channel'));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ollama_enabled: true }));
  });

  it('saves a changed model on blur and leaves an unchanged one alone', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <UnreadSummarySettings
        appSettings={settings({ ollama_model: 'phi3:mini' })}
        onSaveAppSettings={onSave}
      />
    );
    const model = screen.getByLabelText('Ollama model');

    fireEvent.blur(model);
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(model, { target: { value: ' llama3.2 ' } });
    fireEvent.blur(model);

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ollama_model: 'llama3.2' }));
  });

  it('puts the saved address back when the server rejects a new one', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Ollama URL must start with http://'));
    render(<UnreadSummarySettings appSettings={settings()} onSaveAppSettings={onSave} />);
    const url = screen.getByLabelText('Ollama server URL');

    fireEvent.change(url, { target: { value: 'ftp://nope' } });
    fireEvent.blur(url);

    await waitFor(() => expect(url).toHaveValue('http://localhost:11434'));
  });

  it('shows no hosted-provider notice or key field for Ollama', () => {
    render(<UnreadSummarySettings appSettings={settings()} onSaveAppSettings={vi.fn()} />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('API key')).not.toBeInTheDocument();
  });

  it('saves another provider', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<UnreadSummarySettings appSettings={settings()} onSaveAppSettings={onSave} />);
    fireEvent.change(screen.getByLabelText('Model provider'), { target: { value: 'anthropic' } });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ llm_provider: 'anthropic' }));
  });

  it.each(['openai', 'anthropic'] as const)(
    'says that messages leave this computer and can cost money (%s)',
    (llm_provider) => {
      render(
        <UnreadSummarySettings
          appSettings={settings({ llm_provider })}
          onSaveAppSettings={vi.fn()}
        />
      );
      const note = screen.getByRole('note');
      expect(note).toHaveTextContent('leave this computer');
      expect(note).toHaveTextContent('may charge you');
    }
  );

  it('saves the key together with its address, then empties the field', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <UnreadSummarySettings
        appSettings={settings({ llm_provider: 'openai', llm_base_url: 'https://one.example/v1' })}
        onSaveAppSettings={onSave}
      />
    );
    const key = screen.getByLabelText('API key');
    expect(key).toHaveAttribute('type', 'password');
    fireEvent.change(key, { target: { value: ' sk-test ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        llm_base_url: 'https://one.example/v1',
        llm_api_key: 'sk-test',
      })
    );
    await waitFor(() => expect(key).toHaveValue(''));
  });

  it('asks for the address before the key', () => {
    render(
      <UnreadSummarySettings
        appSettings={settings({ llm_provider: 'openai' })}
        onSaveAppSettings={vi.fn()}
      />
    );
    expect(screen.getByLabelText('API key')).toBeDisabled();
  });

  it('says a key is saved and can remove it', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <UnreadSummarySettings
        appSettings={settings({
          llm_provider: 'anthropic',
          llm_base_url: 'https://api.anthropic.com',
          llm_api_key_set: true,
        })}
        onSaveAppSettings={onSave}
      />
    );
    expect(screen.getByText(/A key is saved/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        llm_base_url: 'https://api.anthropic.com',
        llm_api_key: '',
      })
    );
  });
});

describe('llmReady', () => {
  it('needs the switch, a model and, for a hosted provider, an address', () => {
    expect(llmReady(null)).toBe(false);
    expect(llmReady(settings({ ollama_model: 'phi3' }))).toBe(false);
    expect(llmReady(settings({ ollama_enabled: true, ollama_model: 'phi3' }))).toBe(true);
    const hosted = settings({
      ollama_enabled: true,
      ollama_model: 'phi3',
      llm_provider: 'openai',
      llm_model: 'm',
    });
    expect(llmReady(hosted)).toBe(false);
    expect(llmReady({ ...hosted, llm_base_url: 'https://one.example/v1' })).toBe(true);
  });
});
