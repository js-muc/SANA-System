import { useState } from 'react';
import { AlertCircle, KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

/** Shown instead of the app until a user replaces their temporary password. */
export default function SetPassword() {
  const { user, refreshProfile, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!user) return;

    if (password.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    // If only the second step failed last time, don't resend a password that is already set.
    if (!passwordSaved) {
      const { error: passwordError } = await supabase.auth.updateUser({ password });
      if (passwordError) {
        setError(
          passwordError.code === 'same_password'
            ? 'Choose a password different from the temporary one.'
            : passwordError.message
        );
        setSaving(false);
        return;
      }
      setPasswordSaved(true);
    }

    const { error: profileError } = await supabase
      .from('profiles')
      .update({ must_change_password: false })
      .eq('id', user.id);
    if (profileError) {
      setError('Your new password is saved, but we could not finish. Please try again.');
      setSaving(false);
      return;
    }

    await refreshProfile();
    setSaving(false);
  }

  const inputClass =
    'w-full bg-white/5 border border-white/10 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition disabled:opacity-50';
  const labelClass = 'block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wide';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-500 rounded-2xl mb-4 shadow-lg shadow-blue-500/30">
            <KeyRound className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">Set your password</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Replace your temporary password to continue to SANA OS.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white/5 border border-white/10 rounded-2xl p-8 shadow-2xl space-y-4"
        >
          <div>
            <label htmlFor="new-password" className={labelClass}>
              New password
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={passwordSaved}
              className={inputClass}
            />
            <p className="text-xs text-slate-500 mt-1.5">At least 8 characters.</p>
          </div>
          <div>
            <label htmlFor="confirm-password" className={labelClass}>
              Confirm new password
            </label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              disabled={passwordSaved}
              className={inputClass}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-red-500/10 border border-red-500/20 rounded-xl p-3"
            >
              <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
              <p className="text-sm text-red-400">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl transition text-sm"
          >
            {saving ? 'Saving...' : 'Save and continue'}
          </button>
        </form>

        <button
          type="button"
          onClick={signOut}
          className="flex items-center gap-2 mx-auto mt-6 text-slate-400 hover:text-white transition text-sm"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </div>
    </div>
  );
}
