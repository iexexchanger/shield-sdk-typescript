import {
  Shield,
  type Report,
  type CheckResults,
  type ReportContext,
  type CheckStatus,
  type PolicyDecision,
  type RiskAssessment,
  type ReportEvidence,
  type Inspection,
  type EventReceipt,
  type Assessment,
  type AssessmentContext,
  type Config,
  type Mail,
  type MailInspectionInput,
} from "../dist/index.js";

const local = Shield.local();

/*
 * Compile against the built declarations consumed by applications. A project domain is
 * optional, while a private mailbox reference still requires the recipient's domain.
 */
declare const settings: Omit<Config, "domain" | "environment">;
declare const report: Report;
const mayContinue: boolean = local.checks.permits(report, new Date());
Shield.connect(settings);
Shield.connect({ ...settings, domain: "shop.example" });

const recipient = { address_ref: "alias", domain: "mail.example" } satisfies Mail;
const versioned = {
  ...recipient,
  family_v2_ref: "v2",
  family_version: "family-v2",
} satisfies Mail;

type MustBeFalse<T extends false> = T;
type Accepted<T> = T extends Mail ? true : false;

/**
 * A private reference without a domain cannot identify the selected mail provider.
 * Constructing this shape must therefore remain a compile-time error.
 */
export type MissingDomain = MustBeFalse<Accepted<{ address_ref: string }>>;
/**
 * A family identifier is meaningful only under a specific grouping revision.
 * Reject partial evidence even when the base mailbox reference is valid.
 */
export type MissingVersion = MustBeFalse<Accepted<typeof recipient & { family_v2_ref: string }>>;
/**
 * The versioned shape is intended for privacy-preserving requests.
 * A caller cannot append an unredacted address to the same payload.
 */
export type MixedIdentity = MustBeFalse<Accepted<typeof versioned & { address: string }>>;

/**
 * A mutation cannot be retried with an automatically generated replacement key. Detect
 * regressions that silently make either key optional at compile time.
 */
export type CreationRequiresKey = MustBeFalse<
  undefined extends Parameters<Shield["exports"]["create"]>[3] ? true : false
>;
/**
 * The original cancellation may succeed even when its acknowledgment is lost.
 * Applications must be able to retry using the same operation identifier.
 */
export type CancellationRequiresKey = MustBeFalse<
  undefined extends Parameters<Shield["exports"]["cancel"]>[1] ? true : false
>;

/**
 * Verify that public methods and asynchronous iterators both retain their endpoint's
 * checked fields. Loose unknown rows would require manual assertions in applications.
 */
async function readReports(client: Shield, period: { from: string; to: string }) {
  const reports = client.reports;
  const policy = await reports.catalog();
  const code: string | undefined = policy.risk_bands[0]?.code;
  const first = (await reports.attempts(period)).items[0];
  if (first && first.assessment_status !== "not_assessed") {
    const measured: number = first.risk_score;
    const detail = await reports.assessment(first.assessment_id);
    for (const step of detail.related_steps) {
      if (step.assessment_status !== "not_assessed") {
        const contribution: number = step.risk.behavior;
      }
    }
  }
  for await (const page of reports.pages("campaigns", period)) {
    for (const row of page.items) await reports.campaign(row.campaign_id);
  }
  const observed: number = (await reports.registrations(period)).verified_abuse;
  const retries: number | null = (await reports.usage(period)).reported_retries;
  const coverage = await reports.coverage(period);
  const scale: "bands-1" | undefined = coverage.scale_version;
  const shadow: number | undefined = coverage.application.observed;
}

/**
 * Applications should be able to consume a ready manifest immediately
 * after checking its status. A cancellation receipt has no downloadable file.
 */
async function readExportStatus(client: Shield, id: string, key: string) {
  const result = await client.exports.status(id);
  if (result.status === "ready") {
    const digest: string = result.sha256;
    const length: number = result.bytes;
    const encoding: "identity" | "gzip" = result.encoding;
  }
  const receipt = await client.exports.cancel(id, key);
  const cancelled: "cancelled" = receipt.status;
  const noFile: undefined = receipt.bytes;
}

/**
 * A local worker can interpret a report but has no outbound API session. Introducing
 * a network method here would silently expand the capabilities of offline consumers.
 */
export type OfflineChecksCannotSubmit = MustBeFalse<
  "assess" extends keyof typeof local.checks ? true : false
>;

/**
 * Exercise the package's public signatures from a server application. All short-form
 * checks return the same decision type and a prepared request fits the durable API.
 */
async function screenSignals(client: Shield, secret: string) {
  const checks = client.checks;
  const email = local.mail.features("person@example.com", secret);
  const ip = local.network.extract("8.8.8.8", null, [], secret, "site");
  const decision: Report = await checks.screen({ email });
  const networkDecision: Report = await checks.screen({ ip });
  const prepared = local.checks.prepareScreen({ email, ip });
  const combined: Report = await checks.assess(prepared, prepared.attempt_id);
  const order = local.checks.prepareScreen({ action: "exchange.create", email, ip });
  const replay: Report = await checks.assess(order, order.attempt_id);
  const byMail: Report = await checks.screen({ action: "exchange.create", email });
  const byIp: Report = await checks.screen({ action: "exchange.create", ip });
  await checks.screen({
    ip,
    schema_version: 1,
    route_code: "registration",
    registration: { stage: "signup", entry: "web" },
  });
  await checks.email(email, "inspection");
  return [decision, networkDecision, combined, replay, byMail, byIp];
}

type CanScreen<T> = T extends Parameters<Shield["checks"]["screen"]>[0] ? true : false;

/**
 * An otherwise valid context cannot identify the subject of a short check.
 * Require at least one supplied signal even in a guest session.
 */
export type RequireSignal = MustBeFalse<CanScreen<{}>>;

/**
 * Sending a message always requires its recipient. An IP-only check may
 * start a registration, but cannot represent an email delivery.
 */
export type RequireAddressToSend = MustBeFalse<CanScreen<{ ip: string; action: "email.send" }>>;

/**
 * An empty object does not describe any observation. Require the client
 * address or its locally computed reference before the network check.
 */
export type RejectEmptyNetwork = MustBeFalse<CanScreen<{ ip: {} }>>;

/**
 * A raw address and a private reference are mutually exclusive. A caller
 * cannot combine independent observations into one network identity.
 */
export type RejectMixedNetwork = MustBeFalse<CanScreen<{ ip: { ip: string; ip_ref: string } }>>;

/**
 * The SDK supplies a transient guest session only when the actor is omitted.
 * An explicitly selected actor needs the site's own session or account reference.
 */
export type RejectUnboundActor = MustBeFalse<CanScreen<{ ip: string; actor: { type: "guest" } }>>;

/**
 * An exchange still needs a subject when order details are unavailable.
 * The common actor and attempt identifiers do not identify a mailbox or IP.
 */
export type RejectEmptyExchange = MustBeFalse<
  AssessmentContext & { action: "exchange.create" } extends Assessment ? true : false
>;

/**
 * Order facts alone belong to the full assessment API. The convenience
 * method always requires a mail or network signal for the current action.
 */
export type RequireExchangeSignal = MustBeFalse<
  CanScreen<{ action: "exchange.create"; exchange: { operation_ref: string } }>
>;

/**
 * Registration cannot derive a visitor address from a network category
 * alone when a worker restores an attempt with no mailbox.
 */
export type RejectUnboundRegistration = MustBeFalse<
  AssessmentContext & { action: "auth.register"; network: {} } extends Assessment ? true : false
>;

/**
 * An order identifier without a visitor or unpaid counter does not
 * describe a complete assessment even when using the durable API.
 */
export type RejectOrderReferenceAlone = MustBeFalse<
  AssessmentContext & {
    action: "exchange.create";
    exchange: { operation_ref: string };
  } extends Assessment
    ? true
    : false
>;

/**
 * Verification and historical references are assessment evidence. Prevent
 * accidentally passing an entire stored assessment mailbox to inspection.
 */
export type RejectInspectionVerification = MustBeFalse<
  typeof recipient & { verified: false } extends MailInspectionInput ? true : false
>;

/**
 * Standalone checks cannot link identifiers across two reference generations.
 * The domain-only alternative must also preserve this restriction.
 */
export type RejectInspectionRotation = MustBeFalse<
  typeof recipient & { previous_address_ref: string } extends MailInspectionInput ? true : false
>;

/**
 * A minimal connection must support detached methods while preventing writes
 * to the selected site and to any resource obtained through its public API.
 */
function verifyBindings(apiKey: string, baseUrl: string): Promise<Report> {
  const site: Shield = Shield.connect({ apiKey, baseUrl });
  const { screen } = site.checks;
  // @ts-expect-error Only factories can construct an SDK instance.
  new Shield({ apiKey, baseUrl });
  // @ts-expect-error A site cannot be rebound to a second site's checks.
  site.checks = Shield.connect(settings).checks;
  // @ts-expect-error The bound sender must remain immutable.
  site.checks.screen = screen;
  // @ts-expect-error An offline dependency has no credential for a request.
  local.checks.screen({ ip: "8.8.8.8" });
  // @ts-expect-error A typo cannot silently disable enforcement.
  Shield.connect({ apiKey, baseUrl, mode: "off" });
  return screen({ email: "verify@example.org" });
}

/**
 * Application handlers can depend on only the evidence or policy fields
 * they consume. All components refer to the same flat wire receipt, with
 * narrow types for measured risk, retries and model abstentions.
 */
function readDecision(result: Report): boolean {
  const context: ReportContext = result;
  const policy: PolicyDecision = result;
  const risk: RiskAssessment = result;
  const evidence: ReportEvidence = result;
  const checks: CheckResults = result;
  const firstStatus: CheckStatus = checks.checks[0].status;
  const channel: AssessmentContext["channel"] = context.channel;
  const step: NonNullable<AssessmentContext["step"]> = context.step;
  if (policy.decision === "limit") {
    const wait: number = policy.retry_after_seconds;
  } else {
    const noWait: undefined = policy.retry_after_seconds;
  }
  if (risk.assessment_status === "not_assessed") {
    const score: null = risk.risk_score;
    const parts: null = risk.risk;
  } else {
    const email: number = risk.risk.email;
    const score: number = risk.risk_score;
    // @ts-expect-error Nested source totals belong to the validated receipt.
    risk.risk.email = 0;
  }
  if (evidence.model) {
    const noAbstention: undefined = evidence.model_abstention;
  }
  // @ts-expect-error A report has no arbitrary raw dictionary lookup.
  result["unrecognized_extension"];
  // @ts-expect-error A decision is independent of a later delivery receipt.
  result.event_id;
  return local.checks.permits(result);
}

/**
 * The SDK declaration must reflect the same immutable response tree as
 * the runtime. Include arrays, nested policy evidence and shared localized
 * fields so a shallow readonly wrapper cannot pass by accident.
 */
function checkReceiptOwnership(result: Report, inspection: Inspection, event: EventReceipt) {
  // @ts-expect-error Callers cannot replace an enforced decision.
  result.decision = "allow";
  // @ts-expect-error String collections are read-only all the way down.
  result.reason_codes.push("OTHER");
  // @ts-expect-error Check observations cannot be edited in place.
  result.checks[0].message = "changed";
  // @ts-expect-error A nested policy comparison cannot be rewritten.
  result.rule_trace!.entries[0]!.status = "other";
  // @ts-expect-error The model result remains immutable during review.
  result.model!.applied = false;
  // @ts-expect-error Network observations retain their original identity.
  result.network_evidence![0]!.source = "other";
  // @ts-expect-error Alias measurements belong to the original window.
  result.mail_aliases!.features!.new_share_bp = 0;
  // @ts-expect-error A standalone inspection has no business decision.
  inspection.decision;
  // @ts-expect-error Even aggregate counters are immutable on receipt.
  inspection.mail_wave!.groups = 0;
  // @ts-expect-error An event acknowledgment keeps its original identity.
  event.event_id = "other";
  // @ts-expect-error Localized fields are also part of the receipt.
  event.language = "ru";
}
