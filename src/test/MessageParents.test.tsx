import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MessageParents from '../pages/admin/MessageParents';

const mocks = vi.hoisted(() => ({
  role: 'admin',
  invoke: vi.fn(),
  log: [] as object[],
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ profile: { role: mocks.role, school_id: 'school-a' } }),
}));

vi.mock('../lib/supabase', () => {
  const rows: Record<string, () => object[]> = {
    classes: () => [{ id: 'class-a', name: 'Grade 4 East' }],
    students: () => [{ id: 'learner-1', name: 'Amani' }],
    message_log: () => mocks.log,
  };
  const query = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: () => q,
      then: (resolve: (r: object) => void) => resolve({ data: rows[table](), error: null }),
    };
    return q;
  };
  return { supabase: { from: query, functions: { invoke: mocks.invoke } } };
});

const preview = { recipientCount: 12, skippedCount: 3, maxRecipients: 90 };
const sent = {
  sentCount: 11,
  skippedCount: 3,
  failed: [{ email: 'john@x.co', reason: 'Resend is in test mode: …' }],
  warning:
    'Resend is in test mode: it can only send to the account owner’s email until a domain is verified.',
};

async function fillAndReview() {
  render(<MessageParents />);
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Closing day' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Closes Friday.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review & send' }));
  return screen.findByRole('status');
}

beforeEach(() => {
  mocks.role = 'admin';
  mocks.log = [];
  mocks.invoke.mockReset();
});

describe('Message parents', () => {
  it('shows the counts and asks to confirm before sending', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: preview, error: null });
    const confirm = await fillAndReview();

    expect(confirm).toHaveTextContent(
      'This will go to 12 parents. 3 have no email or have opted out.'
    );
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith('send-guardian-email', {
      body: { audience: 'school', subject: 'Closing day', body: 'Closes Friday.', dryRun: true },
    });
    // The school is never sent from the browser.
    expect(JSON.stringify(mocks.invoke.mock.calls[0])).not.toContain('school-a');
  });

  it('sends nothing when the admin cancels', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: preview, error: null });
    const confirm = await fillAndReview();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('shows sent, skipped and failed after sending', async () => {
    mocks.invoke
      .mockResolvedValueOnce({ data: preview, error: null })
      .mockResolvedValueOnce({ data: sent, error: null });
    const confirm = await fillAndReview();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Send' }));

    const results = await screen.findByRole('region', { name: 'Send results' });
    expect(within(results).getByText('Sent').nextSibling).toHaveTextContent('11');
    expect(within(results).getByText('Skipped').nextSibling).toHaveTextContent('3');
    expect(within(results).getByText('Failed').nextSibling).toHaveTextContent('1');
    expect(within(results).getByText(sent.warning)).toBeInTheDocument();
    expect(within(results).getByText('john@x.co')).toBeInTheDocument();
    expect(mocks.invoke).toHaveBeenLastCalledWith('send-guardian-email', {
      body: { audience: 'school', subject: 'Closing day', body: 'Closes Friday.' },
    });
  });

  it('does not offer Send above the limit', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: { recipientCount: 120, skippedCount: 0, maxRecipients: 90 },
      error: null,
    });
    const confirm = await fillAndReview();
    expect(confirm).toHaveTextContent('more than the limit of 90');
    expect(within(confirm).queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });

  it('sends the chosen class', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: preview, error: null });
    render(<MessageParents />);
    fireEvent.click(screen.getByLabelText('A class'));
    fireEvent.change(await screen.findByLabelText('Class'), { target: { value: 'class-a' } });
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Trip' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Bring lunch.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & send' }));
    await screen.findByRole('status');
    expect(mocks.invoke).toHaveBeenCalledWith('send-guardian-email', {
      body: {
        audience: 'class',
        classId: 'class-a',
        subject: 'Trip',
        body: 'Bring lunch.',
        dryRun: true,
      },
    });
  });

  it('needs a subject and message before checking', async () => {
    render(<MessageParents />);
    fireEvent.click(screen.getByRole('button', { name: 'Review & send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a subject.');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('lists past messages', async () => {
    mocks.log = [
      {
        id: 'm1',
        audience: 'class',
        audience_id: 'class-a',
        subject: 'Sports day',
        sent_count: 20,
        skipped_count: 4,
        failed_count: 1,
        created_at: '2026-12-01T08:00:00Z',
      },
    ];
    render(<MessageParents />);
    const row = (await screen.findByText('Sports day')).closest('tr')!;
    expect(row).toHaveTextContent('Grade 4 East');
    expect(row).toHaveTextContent('20');
  });

  it('is only for school admins', () => {
    mocks.role = 'super_admin';
    render(<MessageParents />);
    expect(screen.getByText('Only school admins can message parents.')).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
});
