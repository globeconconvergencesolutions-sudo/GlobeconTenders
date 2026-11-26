import { friendlyErrorMessage, isTechnicalMessage } from "@/lib/api/friendly-error";

export type ParsedClientError = {
  message: string;
  code?: string;
  upgradeUrl?: string;
  contact?: string;
  fieldErrors?: Record<string, string[]>;
};

type ApiErrorPayload = {
  error?: unknown;
  code?: string;
  upgradeUrl?: string;
  contact?: string;
  details?: {
    fieldErrors?: Record<string, string[]>;
    formErrors?: string[];
  };
};

function firstFieldError(
  fieldErrors?: Record<string, string[]>,
): string | null {
  if (!fieldErrors) return null;
  for (const messages of Object.values(fieldErrors)) {
    if (messages[0]) return messages[0];
  }
  return null;
}

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  slug: "Workspace ID",
  adminName: "Admin name",
  adminEmail: "Email",
  adminPassword: "Password",
  email: "Email",
  password: "Password",
  url: "URL",
  starterPackIds: "Kinds of work",
};

/** "Password: String must contain at least 8 character(s)" style message. */
function firstFieldEntry(
  fieldErrors?: Record<string, string[]>,
): string | null {
  if (!fieldErrors) return null;
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (messages?.[0]) {
      const label = FIELD_LABELS[field] ?? field;
      return label + ": " + messages[0];
    }
  }
  return null;
}

export function parseClientError(
  payload: unknown,
  fallback = "Something went wrong",
): ParsedClientError {
  const body = (payload ?? {}) as ApiErrorPayload & {
    errorMessage?: unknown;
  };

  if (typeof body.errorMessage === "string" && !body.error) {
    return {
      message:
        body.errorMessage === "An unknown error has occurred"
          ? "Sync was cut off before it could finish. Sources that already updated are saved. Wait a minute, then sync again."
          : isTechnicalMessage(body.errorMessage)
            ? fallback
            : body.errorMessage,
    };
  }

  const validationField = firstFieldEntry(body.details?.fieldErrors);
  if (body.code === "VALIDATION_ERROR" && validationField) {
    return {
      message: validationField,
      code: body.code,
      fieldErrors: body.details?.fieldErrors,
    };
  }

  if (typeof body.error === "string") {
    return {
      message: isTechnicalMessage(body.error) ? fallback : body.error,
      code: body.code,
      upgradeUrl: body.upgradeUrl,
      contact: body.contact,
      fieldErrors: body.details?.fieldErrors,
    };
  }

  if (body.details && typeof body.details === "object") {
    const details = body.details as ApiErrorPayload["details"];
    const fieldMessage = firstFieldError(details?.fieldErrors);
    if (fieldMessage) {
      return {
        message: fieldMessage,
        code: body.code ?? "VALIDATION_ERROR",
        fieldErrors: details?.fieldErrors,
      };
    }
    if (details?.formErrors?.[0]) {
      return {
        message: details.formErrors[0],
        code: body.code ?? "VALIDATION_ERROR",
      };
    }
  }

  return { message: fallback, code: body.code };
}

export async function readApiError(
  response: Response,
  fallback = "Request failed",
): Promise<ParsedClientError> {
  try {
    const payload = await response.json();
    return parseClientError(payload, fallback);
  } catch {
    return {
      message: fallback,
      code: response.status === 401 ? "UNAUTHORIZED" : undefined,
    };
  }
}

export function isPlanLimitError(error: ParsedClientError): boolean {
  return (
    error.code === "SEAT_LIMIT" ||
    error.code === "SOURCE_LIMIT" ||
    error.code === "SYNC_BLOCKED" ||
    error.code === "ORG_SUSPENDED"
  );
}

/**
 * Message for a caught client-side error (failed fetch, bad JSON, or an Error
 * built from an API body). Never shows raw runtime or SQL text.
 */
export function clientErrorMessage(error: unknown, fallback: string): string {
  const friendly = friendlyErrorMessage(error, "generic");
  return friendly === "Something went wrong. Please try again." ? fallback : friendly;
}
