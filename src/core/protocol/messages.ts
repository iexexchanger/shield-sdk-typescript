import type { Language } from "./context.js";

/**
 * Remote errors can contain HTML, stack traces or fragments of the original request.
 * Select a local message by explicit language and never interpolate the remote error body.
 */
const messages: Readonly<Record<string, readonly [string, string]>> & {
  invalid_response: readonly [string, string];
} = {
  invalid_configuration: [
    "Check your Shield client settings.",
    "Проверьте настройки клиента Shield.",
  ],
  invalid_idempotency_key: [
    "Provide a valid operation identifier.",
    "Укажите корректный идентификатор операции.",
  ],
  invalid_payload: [
    "The request data could not be encoded.",
    "Не удалось подготовить данные запроса.",
  ],
  invalid_mail_input: [
    "Check the email address and local settings.",
    "Проверьте адрес почты и локальные настройки.",
  ],
  smtp_utf8_required: [
    "This address requires SMTPUTF8 support.",
    "Для этого адреса требуется поддержка SMTPUTF8.",
  ],
  transport_failed: [
    "Could not reach the verification service.",
    "Не удалось связаться со службой проверки.",
  ],
  deadline_exceeded: ["The verification timed out.", "Время ожидания проверки истекло."],
  request_failed: ["The request could not be completed.", "Не удалось выполнить запрос."],
  invalid_response: [
    "The verification response could not be validated.",
    "Не удалось подтвердить результат проверки.",
  ],
  invalid_ack: [
    "The event receipt could not be confirmed.",
    "Не удалось подтвердить приём события.",
  ],
  expired: ["The verification result has expired.", "Срок действия результата проверки истёк."],
  401: ["Check your client credentials.", "Проверьте данные доступа клиента."],
  403: ["This operation is not permitted.", "У вас нет доступа к этой операции."],
  409: [
    "The request conflicts with a previous operation.",
    "Запрос конфликтует с предыдущей операцией.",
  ],
  429: [
    "The request limit was reached. Check the project quota.",
    "Достигнут лимит запросов. Проверьте квоту проекта.",
  ],
  http_429: ["The service declined the request.", "Сервис отклонил запрос."],
  rate_limited: ["Wait before retrying this request.", "Подождите перед повтором этого запроса."],
  503: ["The service is temporarily unavailable.", "Сервис временно недоступен."],
};

/**
 * Select a localized message from the stable SDK error categories. Keep server-provided
 * HTML, stack traces and reflected input out of the result.
 */
export function userMessage(
  code: string,
  status: number,
  language: Language,
  retryable: boolean,
  quotaExhausted: boolean,
): string {
  let key = code;
  if (code === "request_failed") {
    if (status === 429 && retryable) {
      key = "rate_limited";
    } else if (status === 429 && !quotaExhausted) {
      key = "http_429";
    } else if (status >= 500) {
      key = "503";
    } else if ([401, 403, 409, 429].includes(status)) {
      key = String(status);
    }
  }
  const pair = Object.hasOwn(messages, key)
    ? (messages[key] ?? messages.invalid_response)
    : messages.invalid_response;
  return pair[language === "ru" ? 1 : 0];
}
