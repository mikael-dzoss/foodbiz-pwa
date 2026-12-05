"use client";

import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field, Input } from "@/components/ui";

export interface PasswordFieldProps {
  id?: string;
  name: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  error?: string;
  hint?: ReactNode;
  describedBy?: string;
  maxLength?: number;
  readOnly?: boolean;
  required?: boolean;
  toggleLabel: string;
  inputTestId: string;
  toggleTestId: string;
  fieldTestId?: string;
}

/**
 * Password field with a 44x44px visibility toggle (`aria-pressed` + accessible label).
 * Suppresses per-field live alerts because parent auth forms announce via a focused error banner.
 */
export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete,
  error,
  hint,
  describedBy,
  maxLength,
  readOnly,
  required,
  toggleLabel,
  inputTestId,
  toggleTestId,
  fieldTestId,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <Field
      id={id}
      label={label}
      hint={hint}
      error={error}
      announceError={false}
      data-testid={fieldTestId}
    >
      {(controlProps) => {
        const mergedDescribedBy =
          [controlProps["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined;

        return (
          <div className="relative">
            <Input
              {...controlProps}
              name={name}
              type={visible ? "text" : "password"}
              autoComplete={autoComplete}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              maxLength={maxLength}
              readOnly={readOnly}
              required={required}
              aria-describedby={mergedDescribedBy}
              data-testid={inputTestId}
              className="pr-12"
            />
            <button
              type="button"
              aria-pressed={visible}
              aria-label={toggleLabel}
              onClick={() => setVisible((prev) => !prev)}
              data-testid={toggleTestId}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 flex min-h-11 min-w-11 items-center justify-center rounded-r-md px-3 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:opacity-70"
            >
              {visible ? (
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        );
      }}
    </Field>
  );
}
