import { PASSWORD_CODE_LENGTH } from "@/domain/auth-password";
import { Field, Input } from "@/components/ui";

export interface OtpCodeFieldProps {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
  readonly readOnly?: boolean;
  readonly fieldTestId: string;
  readonly inputTestId: string;
}

/**
 * Shared 6-digit numeric email OTP field paired with `one-time-code` autofill (`announceError=false`
 * so invalid submissions focus the input directly without duplicate live announcements).
 */
export function OtpCodeField({
  label,
  placeholder,
  value,
  onChange,
  error,
  readOnly = false,
  fieldTestId,
  inputTestId,
}: OtpCodeFieldProps) {
  return (
    <Field label={label} error={error} announceError={false} data-testid={fieldTestId}>
      <Input
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={PASSWORD_CODE_LENGTH}
        pattern="\d{6}"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        readOnly={readOnly}
        required
        className="tracking-widest tabular-nums"
        data-testid={inputTestId}
      />
    </Field>
  );
}
