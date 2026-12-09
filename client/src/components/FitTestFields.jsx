import { useState } from 'react';

// The Respirator Fit Test Record section (Keeley's request, 2026-12-08) - for Respiratory Fit
// Testing sessions, on the trainer's close-out form (PublicSignIn.jsx), the trainer's post-close
// edit page (PublicSessionEdit.jsx) and the office's session page (SessionDetail.jsx). The trainer
// picks the respirator, brand/model and test type once for the class, then each person's size,
// taste threshold and result; anyone tested with something different can be changed on their own
// row. Only a Pass gets the certificate and the training record (server/lib/fitTest.js).
// Each person is locked with Done once entered (Keeley's request, 2026-12-09: with 50 people back
// to back, a stray tap mustn't change someone already finished) - a locked person shows one summary
// line and only opens again with Change.
// The one training this section applies to - matches server/lib/fitTest.js.
export const FIT_TEST_TRAINING_ID = 'TRN-084';

const asOptions = (list) => list.map((v) => ({ value: v, label: v }));
const RESPIRATORS = asOptions(['N95', 'P100', 'Half face', 'Full face']);
const SIZES = asOptions(['XS', 'S', 'M', 'L', 'XL', 'LP', 'N/A']);
const TEST_TYPES = asOptions(['Saccharin', 'Bitrex', 'Quantitative']);
const THRESHOLDS = [
  { value: '10', label: '10' }, { value: '20', label: '20' }, { value: '30', label: '30' }, { value: '>30', label: '>30 (cannot taste)' },
];
const RESULTS = [{ value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }, { value: 'not_performed', label: 'Not performed' }];
const REASONS = [{ value: 'no_taste', label: 'No taste' }, { value: 'facial_hair', label: 'Facial hair' }, { value: 'other', label: 'Other' }];

const BLANK_PERSON = {
  size: '', taste_threshold: '', fit_factor: '', result: '', reason: '', reason_other: '',
  override: false, respirator: '', brand_model: '', test_type: '', confirmed: false,
};

export const EMPTY_FIT_FIELDS = { defaults: { respirator: '', brand_model: '', test_type: '' }, people: {} };

// Saved results ({ defaults, results: { <attendee_id>: {...} } }, as the server's fitDetails()
// returns them) -> this form's value. A person whose respirator differs from the class choice opens
// with their own row's choices showing.
export function fitFieldsFromSaved(fit) {
  const defaults = { ...EMPTY_FIT_FIELDS.defaults, ...(fit?.defaults || {}) };
  const people = {};
  for (const [key, r] of Object.entries(fit?.results || {})) {
    const differs = (r.respirator || '') !== defaults.respirator
      || (r.brand_model || '') !== defaults.brand_model
      || (r.test_type || '') !== defaults.test_type;
    // Already saved = already finished, so they start locked.
    people[key] = { ...BLANK_PERSON, ...r, override: differs && r.result !== 'not_performed', confirmed: true };
  }
  return { defaults, people };
}

// Fit test session data on the admin session page -> the same saved shape.
export function fitSavedFromSession(session) {
  return {
    defaults: { respirator: session.ft_respirator || '', brand_model: session.ft_brand_model || '', test_type: session.ft_test_type || '' },
    results: Object.fromEntries((session.attendees || []).filter((a) => a.fit_result).map((a) => [a.attendee_id, {
      respirator: a.fit_respirator || '', brand_model: a.fit_brand_model || '', size: a.fit_size || '', test_type: a.fit_test_type || '',
      taste_threshold: a.fit_taste_threshold || '', fit_factor: a.fit_fit_factor || '', result: a.fit_result || '',
      reason: a.fit_not_performed_reason || '', reason_other: a.fit_not_performed_other || '',
    }])),
  };
}

// One person's result with the class choices filled in.
export function fitResultFor(value, key) {
  const p = { ...BLANK_PERSON, ...(value.people[key] || {}) };
  const source = p.override ? p : value.defaults;
  return {
    respirator: source.respirator,
    brand_model: source.brand_model,
    test_type: source.test_type,
    size: p.size,
    taste_threshold: p.taste_threshold,
    fit_factor: p.fit_factor,
    result: p.result,
    reason: p.reason,
    reason_other: p.reason_other,
  };
}

// The request fields for the people listed (their keys are attendee IDs).
export function fitFieldsPayload(value, keys) {
  return {
    ft_respirator: value.defaults.respirator,
    ft_brand_model: value.defaults.brand_model,
    ft_test_type: value.defaults.test_type,
    fit_results: Object.fromEntries(keys.map((key) => [key, fitResultFor(value, key)])),
  };
}

// What's still missing from one person's result, as a sentence, or ''.
function personProblem(value, key, name) {
  const r = fitResultFor(value, key);
  const own = value.people[key]?.override;
  if (!r.result) return `Pick Pass, Fail or Not performed for ${name}.`;
  if (r.result === 'not_performed') {
    if (!r.reason) return `Pick why the test was not performed for ${name}.`;
    if (r.reason === 'other' && !String(r.reason_other || '').trim()) return `Type the reason the test was not performed for ${name}.`;
    return '';
  }
  if (!r.respirator) return own ? `Pick the respirator tested for ${name}.` : 'Pick the respirator tested for the class (top of this box).';
  if (!r.test_type) return own ? `Pick the type of fit test for ${name}.` : 'Pick the type of fit test for the class (top of this box).';
  if (!r.size) return `Pick a size for ${name}.`;
  return '';
}

// The first thing still missing, as a sentence, or '' when everyone's complete and marked Done.
export function fitFieldsProblem(value, people) {
  for (const { key, name } of people) {
    const problem = personProblem(value, key, name);
    if (problem) return `Fit test results: ${problem}`;
    if (!value.people[key]?.confirmed) return `Fit test results: check ${name}'s result and tap Done.`;
  }
  return '';
}

const RESULT_LABELS = Object.fromEntries(RESULTS.map((r) => [r.value, r.label]));
const REASON_LABELS = Object.fromEntries(REASONS.map((r) => [r.value, r.label.toLowerCase()]));

// One locked person's result on a line, e.g. "Pass · Half face 3M 6502QL · size M · Bitrex · threshold 10".
function personSummary(value, key) {
  const r = fitResultFor(value, key);
  if (r.result === 'not_performed') {
    return `Not performed (${r.reason === 'other' ? r.reason_other || 'other' : REASON_LABELS[r.reason] || ''})`;
  }
  return [
    RESULT_LABELS[r.result],
    [r.respirator, r.brand_model].filter(Boolean).join(' '),
    r.size && `size ${r.size}`,
    r.test_type,
    r.test_type === 'Quantitative' ? r.fit_factor && `fit factor ${r.fit_factor}` : r.taste_threshold && `threshold ${r.taste_threshold}`,
  ].filter(Boolean).join(' · ');
}

function Choices({ options, value, onChange, danger = [] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => {
        const on = value === o.value;
        const cls = on ? (danger.includes(o.value) ? 'btn-danger' : '') : 'btn-secondary';
        return (
          <button
            key={o.value}
            type="button"
            className={`btn btn-sm ${cls}`}
            aria-pressed={on}
            onClick={() => onChange(on ? '' : o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const smallLabel = { fontSize: 12, fontWeight: 600, color: 'var(--color-text-muted)', margin: '8px 0 4px' };

function RespiratorChoices({ source, onChange, idPrefix }) {
  return (
    <>
      <div style={smallLabel}>Respirator tested</div>
      <Choices options={RESPIRATORS} value={source.respirator} onChange={(v) => onChange({ respirator: v })} />
      <div style={smallLabel}><label htmlFor={`${idPrefix}-brand`}>Brand/Model</label></div>
      <input
        id={`${idPrefix}-brand`}
        value={source.brand_model}
        onChange={(e) => onChange({ brand_model: e.target.value })}
        placeholder="e.g. 3M 6502QL half facepiece"
        style={{ width: '100%' }}
      />
      <div style={smallLabel}>Type of fit test</div>
      <Choices options={TEST_TYPES} value={source.test_type} onChange={(v) => onChange({ test_type: v })} />
    </>
  );
}

function resultBadge(result) {
  if (result === 'pass') return <span className="badge badge-current" style={{ fontSize: 10, marginLeft: 6 }}>Pass</span>;
  if (result === 'fail') return <span className="badge badge-expired" style={{ fontSize: 10, marginLeft: 6 }}>Fail</span>;
  if (result === 'not_performed') return <span className="badge badge-expired" style={{ fontSize: 10, marginLeft: 6 }}>Not performed</span>;
  return <span className="badge badge-missing" style={{ fontSize: 10, marginLeft: 6 }}>No result yet</span>;
}

// `people`: [{ key, name }] - everyone who needs a result. `toolbar`: anything to show above the
// list (the close-out page's Load/Refresh list buttons).
export default function FitTestFields({ value, onChange, people, toolbar = null, emptyNote = null }) {
  const [rowErrors, setRowErrors] = useState({});
  const setDefaults = (changes) => onChange({ ...value, defaults: { ...value.defaults, ...changes } });
  const setPerson = (key, changes) => {
    if (rowErrors[key]) setRowErrors((e) => ({ ...e, [key]: '' }));
    onChange({
      ...value,
      people: { ...value.people, [key]: { ...BLANK_PERSON, ...(value.people[key] || {}), ...changes } },
    });
  };
  const toggleOwn = (key) => {
    const p = { ...BLANK_PERSON, ...(value.people[key] || {}) };
    // Starting their own choices from the class's, so only what's different needs changing.
    setPerson(key, p.override
      ? { override: false }
      : { override: true, respirator: value.defaults.respirator, brand_model: value.defaults.brand_model, test_type: value.defaults.test_type });
  };
  const everyonePassed = () => {
    const next = { ...value.people };
    for (const { key } of people) {
      if (!next[key]?.result) next[key] = { ...BLANK_PERSON, ...(next[key] || {}), result: 'pass' };
    }
    onChange({ ...value, people: next });
  };
  const done = people.filter(({ key }) => value.people[key]?.confirmed).length;
  // Done locks the person and moves on to the next one still open.
  const confirm = (key, name) => {
    const problem = personProblem(value, key, name);
    setRowErrors((e) => ({ ...e, [key]: problem }));
    if (problem) return;
    setPerson(key, { confirmed: true });
    const next = people.find((p) => p.key !== key && !value.people[p.key]?.confirmed);
    if (next) {
      setTimeout(() => document.getElementById(`fit-person-${next.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  };
  // People already Done who use the class choices - changing those choices changes them too.
  const lockedOnClass = people.filter(({ key }) => value.people[key]?.confirmed && !value.people[key]?.override
    && value.people[key]?.result !== 'not_performed').length;

  return (
    <div className="card" style={{ margin: '4px 0 16px', textAlign: 'left' }}>
      <h3 style={{ marginTop: 0, fontSize: 14 }}>Respirator Fit Test Records</h3>
      <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: -6 }}>
        Fills out a Respirator Fit Test Record for each person. Only people marked Pass get the certificate and
        Respiratory Fit Testing on their record.
      </p>

      <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>For the whole class</div>
      <RespiratorChoices source={value.defaults} onChange={setDefaults} idPrefix="fit-class" />
      {lockedOnClass > 0 && (
        <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '6px 0 0' }}>
          Changing these also changes the {lockedOnClass === 1 ? '1 person' : `${lockedOnClass} people`} already marked Done.
        </p>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '16px 0 4px' }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Each person ({done} of {people.length} done)</div>
        {people.length > 0 && done < people.length && (
          <button type="button" className="link-button" onClick={everyonePassed}>Mark the rest Pass</button>
        )}
      </div>
      {toolbar}
      {people.length === 0 && emptyNote}

      {people.map(({ key, name }) => {
        const p = { ...BLANK_PERSON, ...(value.people[key] || {}) };
        const testType = p.override ? p.test_type : value.defaults.test_type;
        const qualitative = testType && testType !== 'Quantitative';
        const tested = p.result !== 'not_performed';
        if (p.confirmed) {
          return (
            <div
              key={key}
              id={`fit-person-${key}`}
              style={{ borderTop: '1px solid var(--color-border)', padding: '8px 0', display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  <span aria-hidden="true" style={{ color: 'var(--color-success, #2e7d32)', marginRight: 4 }}>✓</span>
                  {name}
                  {resultBadge(p.result)}
                </div>
                <div style={{ fontSize: 12, color: p.result === 'pass' ? 'var(--color-text-muted)' : 'var(--color-danger, #b3261e)' }}>
                  {personSummary(value, key)}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPerson(key, { confirmed: false })}
                aria-label={`Change ${name}'s result`}
              >
                Change
              </button>
            </div>
          );
        }
        return (
          <div key={key} id={`fit-person-${key}`} style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0' }}>
            <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
              {name}
              {resultBadge(p.result)}
            </div>
            <div style={smallLabel}>Result</div>
            <Choices options={RESULTS} value={p.result} onChange={(v) => setPerson(key, { result: v })} danger={['fail', 'not_performed']} />
            {p.result === 'not_performed' && (
              <>
                <div style={smallLabel}>Not performed due to</div>
                <Choices options={REASONS} value={p.reason} onChange={(v) => setPerson(key, { reason: v })} />
                {p.reason === 'other' && (
                  <input
                    value={p.reason_other}
                    onChange={(e) => setPerson(key, { reason_other: e.target.value })}
                    placeholder="What was the reason?"
                    aria-label={`Other reason for ${name}`}
                    style={{ width: '100%', marginTop: 6 }}
                  />
                )}
              </>
            )}
            {tested && (
              <>
                <div style={smallLabel}>Size</div>
                <Choices options={SIZES} value={p.size} onChange={(v) => setPerson(key, { size: v })} />
                {qualitative && (
                  <>
                    <div style={smallLabel}>Taste threshold</div>
                    <Choices options={THRESHOLDS} value={p.taste_threshold} onChange={(v) => setPerson(key, { taste_threshold: v })} />
                  </>
                )}
                {testType === 'Quantitative' && (
                  <>
                    <div style={smallLabel}><label htmlFor={`fit-${key}-factor`}>Fit factor (optional)</label></div>
                    <input
                      id={`fit-${key}-factor`}
                      value={p.fit_factor}
                      onChange={(e) => setPerson(key, { fit_factor: e.target.value })}
                      inputMode="decimal"
                      style={{ width: 140 }}
                    />
                  </>
                )}
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => toggleOwn(key)}
                  >
                    {p.override ? 'Use the class respirator instead' : 'Different respirator for this person?'}
                  </button>
                </div>
                {p.override && (
                  <div style={{ paddingLeft: 10, borderLeft: '3px solid var(--color-border)', marginTop: 4 }}>
                    <RespiratorChoices source={p} onChange={(changes) => setPerson(key, changes)} idPrefix={`fit-${key}`} />
                  </div>
                )}
              </>
            )}
            {rowErrors[key] && <p className="error-banner" style={{ margin: '10px 0 0', fontSize: 13 }}>{rowErrors[key]}</p>}
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginTop: 10, width: '100%' }}
              onClick={() => confirm(key, name)}
            >
              Done with {name}
            </button>
          </div>
        );
      })}
    </div>
  );
}
