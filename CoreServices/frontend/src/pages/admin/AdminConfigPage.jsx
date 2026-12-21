import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, RefreshCw, RotateCcw, Save, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { adminService } from '../../services/adminService.js';

// Module 10 batch 2: the Configuration page. Only the settings the server lists can be edited; each shows its range
// and default. Saving shows old → new for every changed value and asks to confirm; "Revert to previous" (undo the
// latest change) and "Reset to defaults" also confirm first. The server validates everything again (type, range,
// readiness weights adding up to 100), stores a version (who, when, old, new) and writes the admin log.

const GROUPS = [
  ['readiness', 'Career readiness weights', 'The four weights must add up to 100. Readiness is recalculated on read with the weights in use.'],
  ['quiz', 'Skill quizzes', 'A full quiz at or above the pass mark verifies the skill. Applies to quizzes graded from now on.'],
  ['matching', 'Career matching', 'Similarity at or above the threshold makes two skills related. Applies to new calculations.'],
  ['interview', 'Mock interviews', 'Applies to new interviews only; a running interview keeps its settings.'],
];

export const formatValue = (def, value) => {
  if (value === undefined || value === null || value === '') return '—';
  if (def.type === 'boolean') return value ? 'On' : 'Off';
  const text = def.type === 'number' ? Number(value).toFixed(2) : String(value);
  return def.unit ? `${text} ${def.unit}` : text;
};

/** The edited value of a setting parsed to its type (numbers from the text field). */
const parse = (def, raw) => (def.type === 'boolean' ? raw : raw === '' ? NaN : Number(raw));

/** Client-side check (the server checks again): message or null. */
export const fieldError = (def, value) => {
  if (def.type === 'boolean') return typeof value === 'boolean' ? null : 'On or off';
  if (!Number.isFinite(value)) return 'Enter a number';
  if (def.type === 'integer' && !Number.isInteger(value)) return 'Whole numbers only';
  if (value < def.min || value > def.max) return `Between ${def.min} and ${def.max}`;
  return null;
};

function ConfirmDialog({ title, rows, note, onConfirm, onCancel, busy, confirmLabel }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-label={title} data-testid="confirm-dialog">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {note && <p className="text-sm text-slate-600">{note}</p>}
        <table className="w-full text-sm" data-testid="confirm-changes">
          <thead><tr className="text-left text-xs text-slate-500 border-b"><th className="py-1.5">Setting</th><th>Old</th><th /><th>New</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-slate-100" data-testid="confirm-row">
                <td className="py-1.5 text-slate-700">{r.label}</td>
                <td className="text-slate-500">{r.old}</td><td className="px-2 text-slate-400">→</td>
                <td className="font-medium text-slate-900">{r.new}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary text-sm" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary text-sm" onClick={onConfirm} disabled={busy} data-testid="confirm-button">
            {busy ? 'Saving…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminConfigPage() {
  const [state, setState] = useState({ kind: 'loading' });
  const [draft, setDraft] = useState({});
  const [confirm, setConfirm] = useState(null); // { kind: save | revert | reset, rows }
  const [busy, setBusy] = useState(false);

  const apply = (data) => {
    setState({ kind: 'ready', data });
    setDraft(Object.fromEntries(data.settings.map((s) => [s.key, s.type === 'boolean' ? s.value : String(s.value)])));
  };
  const load = useCallback(async () => {
    try {
      apply(await adminService.getSettings());
    } catch (err) {
      setState({ kind: 'error', message: err?.response?.data?.message || 'Could not load the settings.' });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const defs = useMemo(() => new Map((data?.settings || []).map((s) => [s.key, s])), [data]);
  const values = useMemo(() => Object.fromEntries((data?.settings || []).map((s) => [s.key, parse(s, draft[s.key])])), [data, draft]);
  const errors = useMemo(() => Object.fromEntries((data?.settings || []).map((s) => [s.key, fieldError(s, values[s.key])])), [data, values]);
  const changed = (data?.settings || []).filter((s) => values[s.key] !== s.value);
  const weightKeys = (data?.settings || []).filter((s) => s.group === 'readiness').map((s) => s.key);
  const weightSum = weightKeys.reduce((n, k) => n + (Number.isFinite(values[k]) ? values[k] : 0), 0);
  const sumOk = weightSum === (data?.weightSum ?? 100);
  const valid = Object.values(errors).every((e) => !e) && sumOk;
  const latest = data?.versions?.[0];
  const label = (key) => defs.get(key)?.label || key;
  const row = (key, oldV, newV) => ({ key, label: label(key), old: formatValue(defs.get(key) || {}, oldV), new: formatValue(defs.get(key) || {}, newV) });

  const ask = (kind) => {
    if (kind === 'save') setConfirm({ kind, rows: changed.map((s) => row(s.key, s.value, values[s.key])) });
    if (kind === 'revert') setConfirm({ kind, rows: latest.changes.map((c) => row(c.key, defs.get(c.key)?.value, c.old)) });
    if (kind === 'reset') {
      setConfirm({ kind, rows: data.settings.filter((s) => s.value !== s.default).map((s) => row(s.key, s.value, s.default)) });
    }
  };

  const run = async () => {
    setBusy(true);
    try {
      const next = confirm.kind === 'save'
        ? await adminService.saveSettings(Object.fromEntries(changed.map((s) => [s.key, values[s.key]])), data.version)
        : confirm.kind === 'revert' ? await adminService.revertSettings(data.version) : await adminService.resetSettings(data.version);
      apply(next);
      toast.success(confirm.kind === 'save' ? 'Settings saved.' : confirm.kind === 'revert' ? 'Reverted to the previous values.' : 'All settings reset to their defaults.');
      setConfirm(null);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save the settings.');
      if (err?.response?.status === 409) { setConfirm(null); load(); }
    } finally {
      setBusy(false);
    }
  };

  const nonDefault = (data?.settings || []).some((s) => s.value !== s.default);

  return (
    <AdminLayout title="Configuration">
      <div className="flex items-center justify-between mb-5 gap-4">
        <p className="text-sm text-slate-500">
          Changes apply to new calculations and new interviews only; stored results stay as they are. AIServices and
          InterviewService pick them up within about a minute.
        </p>
        <button type="button" onClick={load} className="flex items-center gap-2 text-sm text-slate-500 border border-slate-200 bg-white px-3 py-2 rounded-lg shrink-0">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
      {state.kind === 'error' && <p className="text-sm text-red-700" role="alert">{state.message}</p>}

      {state.kind === 'ready' && (
        <div className="space-y-6">
          {GROUPS.map(([group, title, help]) => (
            <section key={group} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4" data-testid={`group-${group}`}>
              <div>
                <h2 className="font-semibold text-slate-800">{title}</h2>
                <p className="text-xs text-slate-500">{help}</p>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                {data.settings.filter((s) => s.group === group).map((s) => (
                  <div key={s.key} className="space-y-1" data-testid={`setting-${s.key}`}>
                    <label htmlFor={s.key} className="text-sm font-medium text-slate-700 block">{s.label}</label>
                    {s.type === 'boolean' ? (
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input id={s.key} type="checkbox" checked={Boolean(draft[s.key])}
                          onChange={(e) => setDraft((d) => ({ ...d, [s.key]: e.target.checked }))} />
                        {draft[s.key] ? 'On' : 'Off'}
                      </label>
                    ) : (
                      <input id={s.key} type="number" min={s.min} max={s.max} step={s.step || 1} value={draft[s.key]}
                        aria-invalid={Boolean(errors[s.key])}
                        className={`w-32 rounded-lg border px-2 py-1 text-sm ${errors[s.key] ? 'border-red-400' : 'border-slate-300'}`}
                        onChange={(e) => setDraft((d) => ({ ...d, [s.key]: e.target.value }))} />
                    )}
                    <p className="text-xs text-slate-500" data-testid="setting-range">
                      {s.type === 'boolean' ? 'On or off' : `Range ${formatValue(s, s.min)} – ${formatValue(s, s.max)}`}
                      {' · '}Default {formatValue(s, s.default)}
                    </p>
                    {errors[s.key] && <p className="text-xs text-red-700" role="alert">{errors[s.key]}</p>}
                    {s.usingDefaultBecauseInvalid && (
                      <p className="text-xs text-amber-700">The stored value was invalid; the default is in use.</p>
                    )}
                  </div>
                ))}
              </div>
              {group === 'readiness' && (
                <p className={`text-sm ${sumOk ? 'text-slate-600' : 'text-red-700 font-medium'}`} data-testid="weights-sum">
                  Total: {weightSum} / {data.weightSum}{!sumOk && ' — the weights must add up to 100'}
                </p>
              )}
            </section>
          ))}

          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary text-sm flex items-center gap-2" disabled={!changed.length || !valid}
              onClick={() => ask('save')} data-testid="save-settings">
              <Save className="w-4 h-4" /> Save changes{changed.length ? ` (${changed.length})` : ''}
            </button>
            <button type="button" className="btn-secondary text-sm flex items-center gap-2" disabled={!latest}
              onClick={() => ask('revert')} data-testid="revert-settings">
              <Undo2 className="w-4 h-4" /> Revert to previous
            </button>
            <button type="button" className="btn-secondary text-sm flex items-center gap-2" disabled={!nonDefault}
              onClick={() => ask('reset')} data-testid="reset-settings">
              <RotateCcw className="w-4 h-4" /> Reset to defaults
            </button>
          </div>

          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3" data-testid="settings-history">
            <h2 className="font-semibold text-slate-800 flex items-center gap-2"><History className="w-4 h-4 text-slate-500" /> Recent changes</h2>
            {data.versions.length === 0 ? <p className="text-sm text-slate-500">No changes yet: every setting uses its default.</p> : (
              <ul className="space-y-2 text-sm">
                {data.versions.map((v) => (
                  <li key={v.version} className="border-b border-slate-100 pb-2" data-testid="settings-version">
                    <span className="font-medium text-slate-800">Version {v.version}</span>
                    <span className="text-slate-500"> · {v.action === 'revert' ? `revert of version ${v.revertOf}` : v.action}
                      {' · '}{v.by?.name || 'unknown admin'} · {new Date(v.at).toLocaleString('en-GB')}</span>
                    <ul className="ml-4 text-slate-600">
                      {v.changes.map((c) => (
                        <li key={c.key}>{label(c.key)}: {formatValue(defs.get(c.key) || {}, c.old)} → {formatValue(defs.get(c.key) || {}, c.new)}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === 'save' ? 'Save these changes?' : confirm.kind === 'revert' ? 'Revert to the previous values?' : 'Reset every setting to its default?'}
          note={confirm.kind === 'revert' ? `Undoes version ${latest?.version}.` : null}
          rows={confirm.rows}
          busy={busy}
          confirmLabel={confirm.kind === 'save' ? 'Confirm and save' : confirm.kind === 'revert' ? 'Confirm revert' : 'Confirm reset'}
          onConfirm={run}
          onCancel={() => setConfirm(null)}
        />
      )}
    </AdminLayout>
  );
}
