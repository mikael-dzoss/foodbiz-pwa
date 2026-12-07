import { Check, X } from "lucide-react";
import { passwordRuleChecks } from "@/domain/auth-password";
import type { AuthDictionary } from "@/domain/i18n";
import { cn } from "@/lib/utils";

export interface PasswordRulesChecklistProps {
  readonly id: string;
  readonly password: string;
  readonly copy: AuthDictionary["passwordReset"];
}

/**
 * Live password strength rule checklist paired with `new-password` fields via `aria-describedby`.
 * Announces readiness transitions politely without interrupting typing.
 */
export function PasswordRulesChecklist({ id, password, copy }: PasswordRulesChecklistProps) {
  const rules = passwordRuleChecks(password);
  const allRulesMet = rules.length && rules.lower && rules.upper && rules.digit && rules.symbol;
  const checklistSummary =
    password.length === 0 ? "" : allRulesMet ? copy.checklistComplete : copy.checklistIncomplete;

  const ruleItems = [
    { key: "length", label: copy.rules.length, met: rules.length },
    { key: "lower", label: copy.rules.lower, met: rules.lower },
    { key: "upper", label: copy.rules.upper, met: rules.upper },
    { key: "digit", label: copy.rules.digit, met: rules.digit },
    { key: "symbol", label: copy.rules.symbol, met: rules.symbol },
  ] as const;

  return (
    <div id={id} className="bg-muted/40 border-border rounded-md border p-3">
      <p className="text-label-sm text-foreground mb-2">{copy.checklistLabel}</p>
      <p
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="password-rules-live-summary"
      >
        {checklistSummary}
      </p>
      <ul className="space-y-1.5" data-testid="password-rules-checklist">
        {ruleItems.map((rule) => (
          <li
            key={rule.key}
            data-testid={`password-rule-${rule.key}`}
            data-met={String(rule.met)}
            className={cn(
              "text-body-sm flex items-center justify-between gap-2",
              rule.met ? "text-primary" : "text-muted-foreground",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              {rule.met ? (
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{rule.label}</span>
            </span>
            <span className="text-label-sm shrink-0">
              {rule.met ? copy.ruleMet : copy.ruleMissing}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
