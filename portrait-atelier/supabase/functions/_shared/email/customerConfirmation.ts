import { EMAIL_BRAND, emailLayout, escapeEmailHtml } from "./emailStyles.ts";

/**
 * Pet Art with Heart — Customer confirmation email.
 *
 * Confirms that the enquiry and photographs arrived.
 * Does not promise a price or completion date.
 */

interface CustomerConfirmationDetails {
  customerName: string;
  petNames: string[];
  canvasWidth: number | null;
  canvasHeight: number | null;
  photographCount: number;
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export function createCustomerConfirmation(details: CustomerConfirmationDetails): EmailContent {
  const { colors } = EMAIL_BRAND;

  const firstName = details.customerName.trim().split(/\s+/)[0] || "there";

  const petNames = details.petNames.filter((name) => name.trim());
  const petDescription = petNames.length > 0 ? petNames.join(", ") : "Your pet portrait";

  const canvasDescription =
    details.canvasWidth !== null && details.canvasHeight !== null
      ? `${details.canvasWidth} × ${details.canvasHeight} cm`
      : "To be discussed";

  const photoDescription =
    details.photographCount === 1
      ? "1 reference photograph received"
      : `${details.photographCount} reference photographs received`;

  const html = emailLayout(
    "Your portrait enquiry",
    `
        <h1 style="font-family:Georgia,serif;font-weight:normal;
          font-size:30px;line-height:1.25;text-align:center;
          color:${colors.heading};margin:0 0 32px;">
          Thank you for sharing your story.
        </h1>

        <p>Hello ${escapeEmailHtml(firstName)},</p>

        <p>Thank you for getting in touch and sharing your
        photographs and ideas with me. Your portrait enquiry
        has arrived safely.</p>

        <p>I'll personally look through everything and get
        back to you to discuss the next steps.</p>

        <table role="presentation" cellpadding="0" cellspacing="0"
          width="100%" style="background:${colors.panel};
          margin:28px 0;">
          <tr>
            <td style="padding:22px 24px;">
              <p style="color:${colors.accent};font-size:12px;
                font-weight:bold;letter-spacing:1px;
                margin:0 0 12px;">
                YOUR ENQUIRY
              </p>

              <p style="margin:0 0 6px;font-weight:bold;">
                ${escapeEmailHtml(petDescription)}
              </p>

              <p style="margin:0 0 6px;">
                Oil on canvas · ${escapeEmailHtml(canvasDescription)}
              </p>

              <p style="margin:0;color:${colors.muted};
                font-size:13px;">
                ${escapeEmailHtml(photoDescription)}
              </p>
            </td>
          </tr>
        </table>

        <p>Thank you for considering me to create something
        so meaningful.</p>

        <p style="margin-top:28px;">Warm wishes,</p>

        <p style="margin:0;">
          <img src="cid:katja-signature@pet-art.net" width="150" height="56" alt="Katja Turnsek" style="display:block;width:150px;height:auto;max-width:100%;border:0;">
        </p>
      `
  );

  const text = [
    `Hello ${firstName},`,
    "",
    "Thank you for getting in touch and sharing your photographs " +
      "and ideas with me. Your portrait enquiry has arrived safely.",
    "",
    "I'll personally look through everything and get back to you " + "to discuss the next steps.",
    "",
    "YOUR ENQUIRY",
    petDescription,
    `Oil on canvas: ${canvasDescription}`,
    photoDescription,
    "",
    "Thank you for considering me to create something so meaningful.",
    "",
    "Warm wishes,",
    "Katja",
    "",
    EMAIL_BRAND.website,
  ].join("\n");

  return {
    subject: "Your portrait enquiry — Pet Art with Heart",
    html,
    text,
  };
}
