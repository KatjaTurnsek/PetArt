import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import nodemailer from "npm:nodemailer@^9";
import { createArtistNotification } from "../_shared/email/artistNotification.ts";

/**
 * Portrait Atelier — Enquiry notification.
 *
 * Server-to-server only.
 * Sends a notification for an already completed enquiry.
 */

const RECIPIENT_EMAIL = "katja@pet-art.net";
const SIGNED_LINK_LIFETIME = 24 * 60 * 60;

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

        if (raw.length > 2048) {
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

      const { data: enquiry, error: enquiryError } = await ctx.supabaseAdmin
        .from("portrait_enquiries")
        .select(
          "id, customer_name, customer_email, customer_message, portrait_choices, expected_reference_count, completed_at, notification_sent_at",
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

      if (enquiry.notification_sent_at) {
        return jsonResponse(
          { success: true, alreadySent: true },
          200,
        );
      }

      // Claim the notification atomically.
      const { data: claimToken, error: claimError } = await ctx.supabaseAdmin
        .rpc(
          "claim_enquiry_notification",
          { p_enquiry_id: enquiryId },
        );

      if (claimError) {
        return jsonResponse(
          { success: false, message: "Notification claim failed." },
          503,
        );
      }

      if (typeof claimToken !== "string") {
        return jsonResponse(
          {
            success: false,
            message: "Notification is already being processed.",
          },
          409,
        );
      }

      let emailAccepted = false;

      try {
        const { data: references, error: referencesError } = await ctx
          .supabaseAdmin
          .from("portrait_reference_files")
          .select("storage_path, reference_type")
          .eq("enquiry_id", enquiryId)
          .order("storage_path");

        if (referencesError || !references) {
          throw new Error("Unable to retrieve photographs.");
        }

        if (
          enquiry.expected_reference_count === null ||
          references.length !== enquiry.expected_reference_count
        ) {
          throw new Error("Photograph count does not match.");
        }

        const photographLinks: string[] = [];

        for (const [index, reference] of references.entries()) {
          const { data: signed, error: signedError } = await ctx.supabaseAdmin
            .storage
            .from("portrait-references")
            .createSignedUrl(
              reference.storage_path,
              SIGNED_LINK_LIFETIME,
            );

          if (signedError || !signed?.signedUrl) {
            throw new Error("Unable to create photograph link.");
          }

          // Convert internal Docker URLs into browser-accessible URLs.
          // Hosted Supabase URLs are preserved unchanged.
          const photographUrl = new URL(signed.signedUrl);

          if (photographUrl.hostname === "kong") {
            photographUrl.protocol = "http:";
            photographUrl.host = "127.0.0.1:54321";
          }

          photographLinks.push(
            `${index + 1}. ${reference.reference_type}\n` +
              photographUrl.toString(),
          );
        }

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
          throw new Error("SMTP configuration is incomplete.");
        }

        const transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: {
            user: username,
            pass: password,
          },
          connectionTimeout: 15000,
          greetingTimeout: 15000,
          socketTimeout: 30000,
        });

        const email = createArtistNotification({
          enquiryId: enquiry.id,
          customerName: enquiry.customer_name,
          customerEmail: enquiry.customer_email,
          customerMessage: enquiry.customer_message,
          portraitChoices: enquiry.portrait_choices,
          photographs: references.map((reference, index) => ({
            type: reference.reference_type,
            url: photographLinks[index].split("\n").slice(1).join("\n"),
          })),
        });

        await transporter.sendMail({
          from: username,
          to: RECIPIENT_EMAIL,
          replyTo: enquiry.customer_email,
          subject: email.subject,
          html: email.html,
          text: email.text,
        });

        emailAccepted = true;

        // Record successful submission to the SMTP server.
        const { data: marked, error: markError } = await ctx.supabaseAdmin.rpc(
          "mark_enquiry_notification_sent",
          {
            p_enquiry_id: enquiryId,
            p_claim_token: claimToken,
          },
        );

        if (markError || marked !== true) {
          return jsonResponse(
            {
              success: false,
              code: "NOTIFICATION_STATE_UNCERTAIN",
              message:
                "Email was accepted by SMTP, but tracking could not be updated.",
            },
            503,
          );
        }

        return jsonResponse(
          {
            success: true,
            notificationSent: true,
          },
          200,
        );
      } catch {
        // Never release a claim after SMTP has accepted the email.
        // Releasing it could cause an immediate duplicate send.
        if (!emailAccepted) {
          await ctx.supabaseAdmin.rpc(
            "release_enquiry_notification",
            {
              p_enquiry_id: enquiryId,
              p_claim_token: claimToken,
            },
          );
        }

        return jsonResponse(
          {
            success: false,
            message: "The notification could not be sent.",
          },
          503,
        );
      }
    },
  ),
};
