import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import nodemailer from "npm:nodemailer@^9";
import { signatureAttachment } from "../_shared/email/signatureAttachment.ts";
import { createCustomerConfirmation } from "../_shared/email/customerConfirmation.ts";

/**
 * Portrait Atelier — Customer confirmation.
 *
 * Server-to-server only.
 * Sends a confirmation email for a completed enquiry.
 * Delivery tracking is independent of the artist notification.
 */

const REPLY_EMAIL = "katja@pet-art.net";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(value);
}

function readDimension(value: unknown): number | null {
  return typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0
    ? value
    : null;
}

export default {
  fetch: withSupabase(
    { auth: "secret" },
    async (request, ctx) => {
      if (request.method !== "POST") {
        return jsonResponse(
          { success: false, message: "Use POST." },
          405,
        );
      }

      let input: unknown;

      try {
        const raw = await request.text();

        if (new TextEncoder().encode(raw).length > 2048) {
          return jsonResponse(
            { success: false, message: "Request too large." },
            413,
          );
        }

        input = JSON.parse(raw) as unknown;
      } catch {
        return jsonResponse(
          { success: false, message: "Invalid JSON." },
          400,
        );
      }

      if (!isRecord(input) || !isUuid(input.enquiryId)) {
        return jsonResponse(
          { success: false, message: "Invalid enquiry ID." },
          422,
        );
      }

      const enquiryId = input.enquiryId;

      // Retrieve the verified enquiry from the database.
      const { data: enquiry, error: enquiryError } = await ctx
        .supabaseAdmin
        .from("portrait_enquiries")
        .select(
          "id, customer_name, customer_email, portrait_choices, expected_reference_count, completed_at, customer_confirmation_sent_at",
        )
        .eq("id", enquiryId)
        .maybeSingle();

      if (enquiryError) {
        return jsonResponse(
          { success: false, message: "Enquiry lookup failed." },
          503,
        );
      }

      if (!enquiry) {
        return jsonResponse(
          { success: false, message: "Enquiry not found." },
          404,
        );
      }

      if (!enquiry.completed_at) {
        return jsonResponse(
          { success: false, message: "Enquiry is not complete." },
          409,
        );
      }

      // Do not resend an already delivered confirmation.
      if (enquiry.customer_confirmation_sent_at) {
        return jsonResponse(
          { success: true, alreadySent: true },
          200,
        );
      }

      // Claim customer confirmation independently
      // of the artist notification.
      const { data: claimToken, error: claimError } = await ctx
        .supabaseAdmin
        .rpc(
          "claim_customer_confirmation",
          { p_enquiry_id: enquiryId },
        );

      if (claimError) {
        return jsonResponse(
          {
            success: false,
            message: "Customer confirmation claim failed.",
          },
          503,
        );
      }

      if (typeof claimToken !== "string") {
        return jsonResponse(
          {
            success: false,
            message: "Customer confirmation is already being processed.",
          },
          409,
        );
      }

      let emailAccepted = false;

      try {
        // Validate the stored customer information.
        const customerName = enquiry.customer_name;
        const customerEmail = enquiry.customer_email;

        if (
          typeof customerName !== "string" ||
          customerName.trim().length === 0 ||
          typeof customerEmail !== "string" ||
          !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(customerEmail)
        ) {
          throw new Error("Invalid customer details.");
        }

        // Read portrait details from the original saved enquiry.
        const choices = isRecord(enquiry.portrait_choices)
          ? enquiry.portrait_choices
          : {};

        const canvas = isRecord(choices.canvas) ? choices.canvas : {};

        const subjects = Array.isArray(choices.subjects)
          ? choices.subjects.filter(isRecord)
          : [];

        const petNames = subjects
          .map((subject) => subject.name)
          .filter(
            (name): name is string =>
              typeof name === "string" &&
              name.trim().length > 0,
          );

        const canvasWidth = readDimension(canvas.width);
        const canvasHeight = readDimension(canvas.height);

        // Verify the original reference photograph count.
        const {
          count: photographCount,
          error: photographError,
        } = await ctx.supabaseAdmin
          .from("portrait_reference_files")
          .select("*", {
            count: "exact",
            head: true,
          })
          .eq("enquiry_id", enquiryId);

        if (
          photographError ||
          photographCount === null ||
          photographCount < 1 ||
          photographCount !== enquiry.expected_reference_count
        ) {
          throw new Error(
            "Unable to verify the reference photographs.",
          );
        }

        // Reuse the existing SMTP configuration.
        const host = Deno.env.get("SMTP_HOST");
        const port = Number(Deno.env.get("SMTP_PORT"));
        const username = Deno.env.get("SMTP_USERNAME");
        const password = Deno.env.get("SMTP_PASSWORD");

        if (
          !host ||
          !Number.isInteger(port) ||
          port < 1 ||
          port > 65535 ||
          !username ||
          !password
        ) {
          throw new Error(
            "SMTP configuration is incomplete.",
          );
        }

        const transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          requireTLS: port !== 465,
          auth: {
            user: username,
            pass: password,
          },
          connectionTimeout: 15000,
          greetingTimeout: 15000,
          socketTimeout: 30000,
        });

        // Generate the existing branded customer email.
        const email = createCustomerConfirmation({
          customerName,
          petNames,
          canvasWidth,
          canvasHeight,
          photographCount,
        });

        // Send only to the customer address stored
        // in the completed enquiry.
        const result = await transporter.sendMail({
          from: {
            name: "Pet Art with Heart",
            address: username,
          },
          to: {
            name: customerName,
            address: customerEmail,
          },
          replyTo: REPLY_EMAIL,
          subject: email.subject,
          html: email.html,
          text: email.text,
          attachments: [signatureAttachment],
        });

        if (result.accepted.length === 0) {
          throw new Error(
            "The SMTP server did not accept the email.",
          );
        }

        emailAccepted = true;

        // Record successful SMTP acceptance.
        const { data: marked, error: markError } = await ctx
          .supabaseAdmin
          .rpc(
            "mark_customer_confirmation_sent",
            {
              p_enquiry_id: enquiryId,
              p_claim_token: claimToken,
            },
          );

        if (markError || marked !== true) {
          return jsonResponse(
            {
              success: false,
              code: "CONFIRMATION_STATE_UNCERTAIN",
              message:
                "Email was accepted by SMTP, but tracking could not be updated.",
            },
            503,
          );
        }

        return jsonResponse(
          {
            success: true,
            customerConfirmationSent: true,
          },
          200,
        );
      } catch {
        // Never immediately release a claim after
        // the SMTP server has accepted the email.
        if (!emailAccepted) {
          await ctx.supabaseAdmin.rpc(
            "release_customer_confirmation",
            {
              p_enquiry_id: enquiryId,
              p_claim_token: claimToken,
            },
          );
        }

        return jsonResponse(
          {
            success: false,
            message: "The customer confirmation could not be sent.",
          },
          503,
        );
      }
    },
  ),
};
