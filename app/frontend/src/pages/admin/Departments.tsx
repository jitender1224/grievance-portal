import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { createDepartmentSchema } from '@grievance/shared';
import { admin, type DepartmentAdminDto } from '../../api/endpoints';
import { DataTable } from '../../components/DataTable';
import { Dialog } from '../../components/Dialog';
import { Field, FormError } from '../../components/Field';
import { apiErrorState, zodFieldErrors, type FieldErrors } from '../../components/forms';
import { useAnnounce } from '../../components/LiveRegion';
import { PageTitle } from '../../components/PageTitle';
import { currentLang } from '../../i18n';

export default function Departments() {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const [rows, setRows] = useState<DepartmentAdminDto[]>([]);
  const [error, setError] = useState<{ form: string; requestId?: string } | null>(null);
  const [form, setForm] = useState({ code: '', en: '', hi: '' });
  const [fields, setFields] = useState<FieldErrors>({});
  const [editing, setEditing] = useState<DepartmentAdminDto | null>(null);
  const [rename, setRename] = useState({ en: '', hi: '' });
  const lang = currentLang();

  const load = useCallback(async () => {
    try {
      setRows((await admin.departments()).items);
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }, [t]);
  useEffect(() => {
    admin.departments().then((r) => setRows(r.items), (err: unknown) => setError(apiErrorState(err, t)));
  }, [t]);

  async function create(e: FormEvent) {
    e.preventDefault();
    const body = { code: form.code.trim().toUpperCase(), name: { en: form.en, hi: form.hi } };
    const parsed = createDepartmentSchema.safeParse(body);
    const errs = parsed.success ? {} : zodFieldErrors(parsed.error, t);
    setFields(errs);
    if (!parsed.success) return;
    try {
      await admin.createDepartment(body);
      setForm({ code: '', en: '', hi: '' });
      announce(t('departments.created', { code: body.code }));
      await load();
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  async function update(d: DepartmentAdminDto, body: { name?: { en: string; hi: string }; active?: boolean }) {
    try {
      await admin.updateDepartment(d.id, body);
      announce(t('departments.updated', { code: d.code }));
      setEditing(null);
      await load();
    } catch (err) {
      setError(apiErrorState(err, t));
    }
  }

  return (
    <>
      <PageTitle>{t('departments.title')}</PageTitle>
      <FormError message={error?.form} requestId={error?.requestId} />
      <DataTable
        caption={t('departments.caption')}
        rows={rows}
        rowKey={(d) => d.id}
        empty={t('departments.none')}
        columns={[
          { key: 'code', header: t('departments.code'), rowHeader: true, cell: (d) => d.code },
          { key: 'name', header: t('departments.name'), cell: (d) => d.name[lang] },
          { key: 'active', header: t('common.state'), cell: (d) => (d.active ? t('common.active') : t('common.inactive')) },
          {
            key: 'actions',
            header: t('complaint.actions'),
            cell: (d) => (
              <span className="row-actions">
                <button type="button" className="button button--ghost" onClick={() => { setRename({ ...d.name }); setEditing(d); }}>
                  {t('departments.rename', { code: d.code })}
                </button>
                <button type="button" className="button button--ghost" onClick={() => void update(d, { active: !d.active })}>
                  {d.active ? t('departments.deactivate', { code: d.code }) : t('departments.activate', { code: d.code })}
                </button>
              </span>
            ),
          },
        ]}
      />
      <section aria-labelledby="new-dept">
        <h2 id="new-dept">{t('departments.new')}</h2>
        <form className="form" noValidate onSubmit={(e) => void create(e)}>
          <Field label={t('departments.code')} hint={t('departments.codeHint')} error={fields.code} required>
            {(p) => <input {...p} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />}
          </Field>
          <Field label={t('departments.nameEn')} error={fields.name} required>
            {(p) => <input {...p} lang="en" value={form.en} onChange={(e) => setForm({ ...form, en: e.target.value })} />}
          </Field>
          <Field label={t('departments.nameHi')} error={fields.name} required>
            {(p) => <input {...p} lang="hi" value={form.hi} onChange={(e) => setForm({ ...form, hi: e.target.value })} />}
          </Field>
          <button className="button" type="submit">{t('departments.create')}</button>
        </form>
      </section>
      <Dialog open={editing !== null} title={t('departments.renameTitle', { code: editing?.code ?? '' })} onClose={() => setEditing(null)}>
        <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); if (editing) void update(editing, { name: rename }); }}>
          <Field label={t('departments.nameEn')} required>
            {(p) => <input {...p} lang="en" value={rename.en} onChange={(e) => setRename({ ...rename, en: e.target.value })} />}
          </Field>
          <Field label={t('departments.nameHi')} required>
            {(p) => <input {...p} lang="hi" value={rename.hi} onChange={(e) => setRename({ ...rename, hi: e.target.value })} />}
          </Field>
          <button className="button" type="submit">{t('common.save')}</button>
        </form>
      </Dialog>
    </>
  );
}
