import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import {
  availableActions,
  MAX_PUSHBACKS,
  REASSIGN_REASON_CODES,
  REJECT_REASON_CODES,
  type ComplaintStatus,
  type DepartmentAdminDto,
} from '@grievance/shared';
import { ApiError } from '../../api/client';
import { admin, catalog, complaints, type ComplaintDto, type ComplaintEventDto } from '../../api/endpoints';
import { useSession } from '../../auth/session';
import { Dialog } from '../../components/Dialog';
import { Field, FormError } from '../../components/Field';
import { apiErrorState } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';
import { OverdueBadge, StatusBadge } from '../../components/StatusBadge';
import { currentLang, formatDate } from '../../i18n';

type Action = 'start' | 'resolve' | 'reject' | 'withdraw' | 'confirm' | 'pushback' | 'assign' | 'reassign';
const NOTE_REQUIRED: Action[] = ['start', 'resolve', 'reject', 'pushback', 'reassign'];

/** Grievance detail for every role: facts, attachments, auto-close banner, history, and the actions the role may take. */
export default function ComplaintDetail() {
  const { t } = useTranslation();
  const { ref = '' } = useParams();
  const { user } = useSession();
  const announce = useAnnounce();
  const [complaint, setComplaint] = useState<ComplaintDto | null>(null);
  const [events, setEvents] = useState<ComplaintEventDto[]>([]);
  const [error, setError] = useState<{ form: string; requestId?: string; notFound?: boolean } | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  // New key only when a dialog opens: its form starts empty, and closing still runs the dialog's focus return.
  const [dialogKey, setDialogKey] = useState(0);
  const [categoryNames, setCategoryNames] = useState<Record<string, { en: string; hi: string }>>({});

  const load = useCallback(async () => {
    try {
      const [c, e] = await Promise.all([complaints.get(ref), complaints.events(ref)]);
      setComplaint(c);
      setEvents(e.items);
    } catch (err) {
      setError({ ...apiErrorState(err, t), notFound: err instanceof ApiError && err.status === 404 });
    }
  }, [ref, t]);

  useEffect(() => {
    Promise.all([complaints.get(ref), complaints.events(ref)]).then(
      ([c, e]) => {
        setComplaint(c);
        setEvents(e.items);
      },
      (err: unknown) => setError({ ...apiErrorState(err, t), notFound: err instanceof ApiError && err.status === 404 }),
    );
    catalog.categories().then((r) => setCategoryNames(Object.fromEntries(r.items.map((c) => [c.code, c.name]))), () => undefined);
  }, [ref, t]);

  if (error?.notFound) {
    return (
      <>
        <PageTitle>{t('errors.notFoundTitle')}</PageTitle>
        <p>{t('complaint.notFound')}</p>
      </>
    );
  }
  if (!complaint || !user) {
    return error ? <FormError message={error.form} requestId={error.requestId} /> : <p role="status">{t('common.loading')}</p>;
  }

  const actions = (availableActions(complaint.status as ComplaintStatus, user.role) as Action[]).filter(
    (a) => !(a === 'pushback' && complaint.pushbackCount >= MAX_PUSHBACKS),
  );

  return (
    <>
      <PageTitle title={complaint.referenceId}>
        {t('complaint.titleWithRef', { ref: complaint.referenceId })}
      </PageTitle>
      <p className="status-line">
        <StatusBadge status={complaint.status} /> {complaint.isOverdue ? <OverdueBadge /> : null}
      </p>
      {complaint.status === 'RESOLVED' && complaint.autoCloseAt && user.role === 'CITIZEN' ? (
        <p className="notice" role="note">
          {t('complaint.autoCloseBanner', { date: formatDate(complaint.autoCloseAt) })}
        </p>
      ) : null}

      <section aria-labelledby="facts">
        <h2 id="facts">{complaint.title}</h2>
        <dl className="facts">
          <dt>{t('fields.category')}</dt>
          <dd>{categoryNames[complaint.categoryCode]?.[currentLang()] ?? complaint.categoryCode}</dd>
          <dt>{t('fields.location')}</dt>
          <dd>{complaint.location}</dd>
          <dt>{t('complaint.filedOn')}</dt>
          <dd><time dateTime={complaint.createdAt}>{formatDate(complaint.createdAt)}</time></dd>
          <dt>{t('fields.description')}</dt>
          <dd className="prewrap">{complaint.description}</dd>
        </dl>
      </section>

      <section aria-labelledby="files">
        <h2 id="files">{t('complaint.attachments')}</h2>
        {complaint.attachments.length === 0 ? (
          <p>{t('complaint.noAttachments')}</p>
        ) : (
          <ul>
            {complaint.attachments.map((a) => (
              <li key={a.id}>
                <a href={complaints.attachmentUrl(complaint.referenceId, a.id)} download>
                  {t('complaint.download', { name: a.originalName, size: Math.ceil(a.size / 1024) })}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {actions.length > 0 ? (
        <section aria-labelledby="actions">
          <h2 id="actions">{t('complaint.actions')}</h2>
          <ul className="action-list">
            {actions.map((a) => (
              <li key={a}>
                <button type="button" className={`button${a === 'reject' || a === 'withdraw' ? ' button--secondary' : ''}`} onClick={() => {
                    setDialogKey((k) => k + 1);
                    setAction(a);
                  }}>
                  {t(`actions.${a}.button`)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="history">
        <h2 id="history">{t('complaint.history')}</h2>
        <ol className="timeline">
          {events.map((e) => (
            <li key={e.seq}>
              <p>
                <strong>{t(`events.${e.type}`)}</strong>
                {e.toStatus && e.type !== 'CREATED' ? <> {t('complaint.toStatus', { status: t(`status.${e.toStatus}`) })}</> : null}
              </p>
              <p className="hint">
                {t(`roles.${e.actorRole}`)} · <time dateTime={e.createdAt}>{formatDate(e.createdAt)}</time>
                {e.reasonCode ? <> · {t(`reasons.${e.reasonCode}`)}</> : null}
              </p>
              {e.note ? <p className="prewrap">{e.note}</p> : null}
            </li>
          ))}
        </ol>
      </section>

      <ActionDialog
        key={dialogKey}
        action={action}
        referenceId={complaint.referenceId}
        currentDepartmentId={complaint.departmentId}
        onClose={() => setAction(null)}
        onDone={(msg) => {
          setAction(null);
          announce(msg);
          void load();
        }}
      />
    </>
  );
}

function ActionDialog(props: { action: Action | null; referenceId: string; currentDepartmentId: string | null; onClose: () => void; onDone: (m: string) => void }) {
  const { t } = useTranslation();
  const { action } = props;
  const [note, setNote] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState<DepartmentAdminDto[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lang = currentLang();

  // The parent remounts this dialog per action (key), so its form state starts empty each time.
  useEffect(() => {
    if (action === 'assign' || action === 'reassign') {
      admin.departments().then((r) => setDepartments(r.items.filter((d) => d.active)), () => setDepartments([]));
    }
  }, [action]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!action) return;
    const errs: Record<string, string> = {};
    const trimmed = note.trim();
    if (NOTE_REQUIRED.includes(action) && trimmed.length < 10) errs.note = trimmed ? t('validation.tooShort', { min: 10 }) : t('validation.required');
    if ((action === 'reject' || action === 'reassign') && !reasonCode) errs.reasonCode = t('validation.required');
    if ((action === 'assign' || action === 'reassign') && !departmentId) errs.departmentId = t('validation.required');
    setFields(errs);
    if (Object.keys(errs).length) return;
    const body: Record<string, unknown> = {};
    if (trimmed) body.note = trimmed;
    if (action === 'reject' || action === 'reassign') body.reasonCode = reasonCode;
    if (action === 'assign') body.departmentId = departmentId;
    if (action === 'reassign') body.toDepartmentId = departmentId;
    setBusy(true);
    setError(null);
    try {
      await complaints.act(props.referenceId, action, body);
      props.onDone(t(`actions.${action}.done`));
    } catch (err) {
      setError(apiErrorState(err, t));
    } finally {
      setBusy(false);
    }
  }

  const reasons = action === 'reject' ? REJECT_REASON_CODES : REASSIGN_REASON_CODES;
  return (
    <Dialog open={action !== null} title={action ? t(`actions.${action}.title`) : ''} onClose={props.onClose}>
      {action ? (
        <form className="form" noValidate onSubmit={(e) => void submit(e)}>
          <p>{t(`actions.${action}.help`)}</p>
          <FormError message={error?.form} requestId={error?.requestId} />
          {action === 'assign' || action === 'reassign' ? (
            <Field label={t('fields.department')} error={fields.departmentId} required>
              {(p) => (
                <select {...p} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                  <option value="">{t('common.choose')}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name[lang]}
                      {d.id === props.currentDepartmentId ? ` (${t('common.current')})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          {action === 'reject' || action === 'reassign' ? (
            <Field label={t('fields.reason')} error={fields.reasonCode} required>
              {(p) => (
                <select {...p} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
                  <option value="">{t('common.choose')}</option>
                  {reasons.map((r) => (
                    <option key={r} value={r}>
                      {t(`reasons.${r}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          {action !== 'confirm' ? (
            <Field label={t('fields.note')} hint={t('fields.noteHint', { min: 10, max: 1000 })} error={fields.note} required={NOTE_REQUIRED.includes(action)}>
              {(p) => <textarea {...p} rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          ) : null}
          <div className="actions">
            <button className="button" type="submit" disabled={busy}>
              {busy ? t('common.working') : t(`actions.${action}.submit`)}
            </button>
            <button className="button button--secondary" type="button" onClick={props.onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : null}
    </Dialog>
  );
}
