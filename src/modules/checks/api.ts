import { ShieldError } from "../../error.js";
import type { Pipeline } from "../../core/http/pipeline.js";
import type { Assessment, ScreenInput } from "./input.js";
import type { Inspection, Report } from "./report.js";
import type { MailInspectionInput } from "../mail/identity.js";

import { isReport, isInspection } from "./receipt.js";
import { integrationSDK, type Language } from "../../core/protocol/context.js";
import { record, type JsonObject } from "../../core/validation/values.js";
import { validAssessment, validEmailInspection, validIpInspection } from "./validation.js";
import { prepareScreen, assembleScreen } from "./screen.js";
import { permits } from "./decision.js";
import { riskBand } from "./risk-bands.js";

/**
 * Bind only the language needed to describe a malformed screen request.
 * Neither preparing an attempt nor evaluating a previously received report
 * needs a credential or a live connection.
 */
export function checkTools(language: Language) {
  return Object.freeze({
    /**
     * Prepare one operation without sending it. Missing attempt, flow and
     * guest identifiers are generated here. Save the result with its key and
     * use assess for each delivery attempt. Calling prepareScreen again can
     * produce a different identity and timestamp.
     */
    prepareScreen(input: ScreenInput): Assessment {
      return prepareScreen(input, language);
    },

    /**
     * Check a validated report immediately before committing the action.
     * A current shadow report leaves local rules in charge. Enforcement
     * requires allow. An expired report fails in either mode.
     */
    permits,

    /**
     * Convert an integer score from 0 through 100 to its bands-1 label.
     * Leave the band null for an unassessed result. Fractional and
     * out-of-range scores raise RangeError.
     */
    riskBand,
  });
}

/**
 * Bind checks to one policy revision and mode. The command builders capture
 * application fields inside the pipeline's input boundary. Receipt validation
 * uses only the serialized snapshot retained by the pipeline.
 */
export function connectedChecks(session: Pipeline) {
  const { project, execute } = session;

  /**
   * Submit a prepared command under the caller's operation key. This
   * closure is shared by direct submissions and the short screen form, so
   * both routes compare a reply with the same set of transmitted fields.
   */
  function assess(input: Assessment, key: string, language?: Language): Promise<Report> {
    return execute({
      path: "assess",
      key,
      language,

      /**
       * Apply the site's policy to the operation only at submission time.
       * Keep the original SDK marker when replaying a persisted attempt.
       */
      payload() {
        if (!record(input)) {
          throw new TypeError("invalid_assessment");
        }
        const { sdk_version = integrationSDK, ...context } = input;
        return {
          sdk_version,
          ...context,
          domain: project.domain,
          language: language ?? project.language,
          policy_version: project.policyVersion,
        };
      },
      validate: validAssessment,

      /**
       * Check the receipt against the transmitted attempt and expiry.
       * Never return an apparently valid decision bound to another flow.
       */
      decode(reply, sent, selected): Report {
        if (!isReport(reply, sent, project.mode, project.policyVersion)) {
          throw new ShieldError("invalid_response", 0, false, 0, selected);
        }
        return reply;
      },
    });
  }

  /**
   * A signal inspection has no decision or business attempt. Both endpoints
   * use the same policy-bound evidence decoder and independent replay keys.
   */
  function inspection(reply: JsonObject, _sent: JsonObject, language: Language): Inspection {
    if (!isInspection(reply, project.policyVersion)) {
      throw new ShieldError("invalid_response", 0, false, 0, language);
    }
    return reply;
  }

  return Object.freeze({
    ...checkTools(session.language),

    /**
     * Submit a durable attempt, including any evidence for a follow-up
     * step. Reuse the same command and key after an interrupted delivery.
     * A valid refusal resolves to an immutable Report, including nested
     * evidence. A mismatched receipt rejects the promise with ShieldError.
     */
    assess,

    /**
     * Assess one email, a server-resolved IP, or both in one request.
     * The action defaults to auth.register. Select exchange.create to
     * screen an order with the same signals. The attempt ID becomes the
     * operation key unless you supply a key explicitly.
     */
    async screen(input: ScreenInput, key?: string, language?: Language): Promise<Report> {
      const prepared = assembleScreen(input, language ?? session.language);
      return assess(prepared, key === undefined ? prepared.attempt_id : key, language);
    },

    /**
     * Inspect an address, its private references or just a domain. The
     * result describes mailbox evidence and carries a check ID. Use a
     * business assessment when the application needs an admission decision.
     */
    email(email: MailInspectionInput, key: string, language?: Language): Promise<Inspection> {
      return execute({
        path: "email/check",
        key,
        language,

        /**
         * Keep the recipient domain inside email. The optional outer
         * domain identifies the site associated with the credential.
         */
        payload: () => ({
          email,
          domain: project.domain,
          language: language ?? project.language,
          policy_version: project.policyVersion,
        }),
        validate: validEmailInspection,
        decode: inspection,
      });
    },

    /**
     * Inspect a single IPv4 or IPv6 literal. Resolve trusted proxy headers
     * on the application server first. This endpoint returns observations
     * without creating a business attempt or issuing a decision.
     */
    ip(ip: string, key: string, language?: Language): Promise<Inspection> {
      return execute({
        path: "ip/check",
        key,
        language,

        /**
         * A standalone inspection accepts only the observed address.
         * Prefix references and local provider data belong to assessments.
         */
        payload: () => ({
          network: { ip },
          domain: project.domain,
          language: language ?? project.language,
          policy_version: project.policyVersion,
        }),
        validate: validIpInspection,
        decode: inspection,
      });
    },
  });
}
