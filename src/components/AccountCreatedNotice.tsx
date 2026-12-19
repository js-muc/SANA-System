import { useState } from 'react';
import { CheckCircle, Copy, X } from 'lucide-react';
import type { CreatedAccount } from '../lib/accounts';

/** Shows a new account's sign-in details. The password cannot be retrieved again later. */
export default function AccountCreatedNotice({
  account,
  onClose,
}: {
  account: CreatedAccount;
  onClose: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState('');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(
        `Email: ${account.email}\nTemporary password: ${account.temporaryPassword}`
      );
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Could not copy. Please write the details down.');
    }
  }

  return (
    <div role="status" className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 mb-6">
      <div className="flex items-start gap-3">
        <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-900">Account created for {account.profile.name}</p>
          <p className="text-sm text-slate-600 mt-1">
            Share these details privately. The password is shown only once, and they will choose
            their own when they first sign in.
          </p>
          <dl className="mt-3 text-sm space-y-1">
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">Email:</dt>
              <dd className="font-medium text-slate-900 break-all">{account.email}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">Temporary password:</dt>
              <dd className="font-mono font-semibold text-slate-900">
                {account.temporaryPassword}
              </dd>
            </div>
          </dl>
          <div className="flex items-center gap-3 mt-3">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium px-3 py-1.5 rounded-xl transition"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy details
            </button>
            <span className="text-sm text-slate-500">{copyStatus}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className="p-1 text-slate-400 hover:text-slate-600 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
