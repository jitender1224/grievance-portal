import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface ControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  required?: boolean;
}

/**
 * Label + hint + error wiring for one control (WCAG 1.3.1, 3.3.1, 3.3.2): the visible label is bound with htmlFor, hint and
 * error are tied with aria-describedby, and required is stated in text, not only by an asterisk.
 */
export function Field(props: { label: string; hint?: string; error?: string; required?: boolean; children: (p: ControlProps) => ReactNode }) {
  const id = useId();
  const { t } = useTranslation();
  const hintId = props.hint ? `${id}-hint` : undefined;
  const errorId = props.error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${props.error ? ' field--error' : ''}`}>
      <label htmlFor={id}>
        {props.label}
        {props.required ? <span className="required"> ({t('common.required')})</span> : null}
      </label>
      {props.hint ? (
        <p id={hintId} className="hint">
          {props.hint}
        </p>
      ) : null}
      {props.error ? (
        <p id={errorId} className="error-text">
          {props.error}
        </p>
      ) : null}
      {props.children({ id, 'aria-describedby': describedBy, 'aria-invalid': props.error ? true : undefined, required: props.required })}
    </div>
  );
}

/** Form-level error (API failures). role="alert" announces it at once. */
export function FormError({ message, requestId }: { message?: string | null; requestId?: string }) {
  const { t } = useTranslation();
  if (!message) return null;
  return (
    <div role="alert" className="form-error">
      <p>{message}</p>
      {requestId ? <p className="hint">{t('errors.reference', { id: requestId })}</p> : null}
    </div>
  );
}
