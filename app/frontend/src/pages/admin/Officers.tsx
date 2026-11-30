import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { createOfficerSchema } from '@grievance/shared';
import { admin, type DepartmentAdminDto, type OfficerDto } from '../../api/endpoints';
import { DataTable } from '../../components/DataTable';
import { Dialog } from '../../components/Dialog';
import { Field, FormError } from '../../components/Field';
import { apiErrorState, zodFieldErrors, type FieldErrors } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';
import { currentLang } from '../../i18n';

export default function Officers() {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const [rows, setRows] = useState<OfficerDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentAdminDto[]>([]);
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [form, setForm] = useState({ name: '', mobile: '', departmentId: '' });
  const [fields, setFields] = useState<FieldErrors>({});
  const [created, setCreated] = useState<{ name: string; password: string } | null>(null);
  const [moving, setMoving] = useState<OfficerDto | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const lang = currentLang();
  const deptName = (id: string | null) => departments.find((d) => d.id === id)?.name[lang] ?? '';

  const load = useCallback(async () => {
    try {
      const [o, d] = await Promise.all([admin.officers(), admin.departments()]);
      setRows(o.items);
      setDepartments(d.items);
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }, [t]);
  useEffect(() => {
    Promise.all([admin.officers(), admin.departments()]).then(
      ([o, d]) => {
        setRows(o.items);
        setDepartments(d.items);
      },
      (err: unknown) => setError(apiErrorState(err, t)),
    );
  }, [t]);

  async function create(e: FormEvent) {
    e.preventDefault();
    const parsed = createOfficerSchema.safeParse(form);
    setFields(parsed.success ? {} : zodFieldErrors(parsed.error, t));
    if (!parsed.success) return;
    try {
      const res = await admin.createOfficer(form);
      setForm({ name: '', mobile: '', departmentId: '' });
      setCreated({ name: res.officer.name, password: res.temporaryPassword });
      await load();
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  async function update(o: OfficerDto, body: { departmentId?: string; active?: boolean }) {
    setError(null);
    try {
      await admin.updateOfficer(o.id, body);
      announce(t('officers.updated', { name: o.name }));
      setMoving(null);
      await load();
    } catch (err) {
      setError(apiErrorState(err, t));
      setMoving(null);
    }
  }

  return (
    <>
      <PageTitle>{t('officers.title')}</PageTitle>
      <FormError message={error?.form} requestId={error?.requestId} />
      <DataTable
        caption={t('officers.caption')}
        rows={rows}
        rowKey={(o) => o.id}
        empty={t('officers.none')}
        columns={[
          { key: 'name', header: t('fields.name'), rowHeader: true, cell: (o) => o.name },
          { key: 'mobile', header: t('fields.mobile'), cell: (o) => o.mobileMasked },
          { key: 'dept', header: t('fields.department'), cell: (o) => deptName(o.departmentId) },
          { key: 'state', header: t('common.state'), cell: (o) => (o.active ? t('common.active') : t('common.inactive')) },
          {
            key: 'actions',
            header: t('complaint.actions'),
            cell: (o) => (
              <span className="row-actions">
                <button type="button" className="button button--ghost" onClick={() => { setMoveTo(''); setMoving(o); }}>
                  {t('officers.move', { name: o.name })}
                </button>
                <button type="button" className="button button--ghost" onClick={() => void update(o, { active: !o.active })}>
                  {o.active ? t('officers.deactivate', { name: o.name }) : t('officers.activate', { name: o.name })}
                </button>
              </span>
            ),
          },
        ]}
      />
      <section aria-labelledby="new-officer">
        <h2 id="new-officer">{t('officers.new')}</h2>
        <form className="form" noValidate onSubmit={(e) => void create(e)}>
          <Field label={t('fields.name')} error={fields.name} required>
            {(p) => <input {...p} autoComplete="off" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
          </Field>
          <Field label={t('fields.mobile')} hint={t('fields.mobileHint')} error={fields.mobile} required>
            {(p) => <input {...p} type="tel" inputMode="numeric" autoComplete="off" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />}
          </Field>
          <Field label={t('fields.department')} error={fields.departmentId} required>
            {(p) => (
              <select {...p} value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                <option value="">{t('common.choose')}</option>
                {departments.filter((d) => d.active).map((d) => (
                  <option key={d.id} value={d.id}>{d.name[lang]}</option>
                ))}
              </select>
            )}
          </Field>
          <button className="button" type="submit">{t('officers.create')}</button>
        </form>
      </section>

      <Dialog open={created !== null} title={t('officers.createdTitle')} onClose={() => setCreated(null)}>
        <p>{t('officers.createdText', { name: created?.name ?? '' })}</p>
        <p className="secret" aria-label={t('officers.tempPassword')}>
          <code>{created?.password}</code>
        </p>
        <p className="notice">{t('officers.createdWarning')}</p>
        <button type="button" className="button" onClick={() => setCreated(null)}>{t('officers.createdDone')}</button>
      </Dialog>

      <Dialog open={moving !== null} title={t('officers.moveTitle', { name: moving?.name ?? '' })} onClose={() => setMoving(null)}>
        <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); if (moving && moveTo) void update(moving, { departmentId: moveTo }); }}>
          <p>{t('officers.moveHelp')}</p>
          <Field label={t('fields.department')} required>
            {(p) => (
              <select {...p} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                <option value="">{t('common.choose')}</option>
                {departments.filter((d) => d.active && d.id !== moving?.departmentId).map((d) => (
                  <option key={d.id} value={d.id}>{d.name[lang]}</option>
                ))}
              </select>
            )}
          </Field>
          <button className="button" type="submit">{t('officers.moveSubmit')}</button>
        </form>
      </Dialog>
    </>
  );
}
