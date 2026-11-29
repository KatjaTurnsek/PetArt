import { EMAIL_BRAND, emailLayout, escapeEmailHtml } from "./emailStyles.ts";

/**
 * Pet Art with Heart — Artist enquiry notification.
 *
 * A readable overview of the customer's portrait request,
 * with temporary links to private reference photographs.
 */

interface PhotographLink {
  type: string;
  url: string;
}

interface ArtistNotificationDetails {
  enquiryId: string;
  customerName: string;
  customerEmail: string;
  customerMessage: string | null;
  portraitChoices: Record<string, unknown>;
  photographs: PhotographLink[];
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function displayValue(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  return "Not specified";
}

function detailRow(label: string, value: string): string {
  const { colors } = EMAIL_BRAND;

  return `
      <tr>
        <td style="padding:9px 0;color:${colors.muted};
          font-size:13px;vertical-align:top;width:38%;">
          ${escapeEmailHtml(label)}
        </td>
        <td style="padding:9px 0;color:${colors.heading};
          font-size:14px;vertical-align:top;">
          ${escapeEmailHtml(value)}
        </td>
      </tr>
    `;
}

function sectionHeading(label: string): string {
  const { colors } = EMAIL_BRAND;

  return `
      <h2 style="font-family:Arial,Helvetica,sans-serif;
        font-size:12px;letter-spacing:1.5px;
        text-transform:uppercase;color:${colors.accent};
        margin:30px 0 12px;">
        ${escapeEmailHtml(label)}
      </h2>
    `;
}

export function createArtistNotification(details: ArtistNotificationDetails): EmailContent {
  const { colors } = EMAIL_BRAND;

  const choices = details.portraitChoices;
  const canvas = asRecord(choices.canvas);
  const background = asRecord(choices.background);
  const framing = asRecord(choices.framing);

  const subjects = Array.isArray(choices.subjects) ? choices.subjects.map(asRecord) : [];

  const petNames = subjects
    .map((subject) => subject.name)
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0);

  const canvasSize =
    typeof canvas.width === "number" && typeof canvas.height === "number"
      ? `${canvas.width} × ${canvas.height} cm`
      : "Not specified";

  const petDescription = petNames.length > 0 ? petNames.join(", ") : "Not specified";

  const safePhotographs = details.photographs.filter((photo) => {
    try {
      const url = new URL(photo.url);

      return (
        url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
      );
    } catch {
      return false;
    }
  });

  const photographHtml = safePhotographs
    .map(
      (photo, index) => `
      <tr>
        <td style="padding:8px 0;">
          <a href="${escapeEmailHtml(photo.url)}"
            style="color:${colors.accent};
            font-size:14px;text-decoration:underline;">
            View photograph ${index + 1}
          </a>
          <span style="color:${colors.muted};
            font-size:12px;">
            (${escapeEmailHtml(photo.type)})
          </span>
        </td>
      </tr>
    `
    )
    .join("");

  const html = emailLayout(
    "New Portrait Atelier enquiry",
    `
        <h1 style="font-family:Georgia,serif;
          font-weight:normal;font-size:30px;
          line-height:1.25;color:${colors.heading};
          margin:0 0 10px;">
          A new portrait enquiry
        </h1>

        <p style="color:${colors.muted};margin:0 0 28px;">
          Someone has shared their portrait ideas with you.
        </p>

        ${sectionHeading("Customer details")}

        <table role="presentation" width="100%"
          cellpadding="0" cellspacing="0">
          ${detailRow("Name", details.customerName)}
          ${detailRow("Email", details.customerEmail)}
        </table>

        ${sectionHeading("Portrait details")}

        <table role="presentation" width="100%"
          cellpadding="0" cellspacing="0"
          style="background:${colors.panel};">
          <tr>
            <td style="padding:16px 22px;">
              <table role="presentation" width="100%"
                cellpadding="0" cellspacing="0">
                ${detailRow("Pet names", petDescription)}
                ${detailRow("Number of pets", displayValue(choices.numberOfPets))}
                ${detailRow("Canvas size", canvasSize)}
                ${detailRow("Canvas shape", displayValue(canvas.shape))}
                ${detailRow("Background", displayValue(background.type))}
                ${detailRow("Frame", displayValue(framing.selectedFrame))}
                ${detailRow("Artist advice requested", displayValue(choices.wantsAdvice))}
              </table>
            </td>
          </tr>
        </table>

        ${sectionHeading("Customer message")}

        <div style="border-left:3px solid ${colors.accent};
          padding:4px 0 4px 18px;
          color:${colors.body};white-space:pre-wrap;">
          ${escapeEmailHtml(details.customerMessage || "No message provided.")}
        </div>

        ${sectionHeading("Reference photographs")}

        <p style="margin:0 0 10px;">
          ${details.photographs.length} photograph(s) received
        </p>

        <table role="presentation" width="100%"
          cellpadding="0" cellspacing="0">
          ${photographHtml}
        </table>

        <p style="font-size:12px;color:${colors.muted};
          margin-top:12px;">
          Private photograph links expire after 24 hours.
        </p>

        ${sectionHeading("Enquiry reference")}

        <p style="font-size:12px;color:${colors.muted};
          overflow-wrap:anywhere;">
          ${escapeEmailHtml(details.enquiryId)}
        </p>
      `
  );

  const text = [
    "NEW PORTRAIT ATELIER ENQUIRY",
    "",
    `Customer: ${details.customerName}`,
    `Email: ${details.customerEmail}`,
    "",
    "PORTRAIT DETAILS",
    `Pet names: ${petDescription}`,
    `Number of pets: ${displayValue(choices.numberOfPets)}`,
    `Canvas size: ${canvasSize}`,
    `Canvas shape: ${displayValue(canvas.shape)}`,
    `Background: ${displayValue(background.type)}`,
    `Frame: ${displayValue(framing.selectedFrame)}`,
    `Artist advice requested: ${displayValue(choices.wantsAdvice)}`,
    "",
    "CUSTOMER MESSAGE",
    details.customerMessage || "No message provided.",
    "",
    "REFERENCE PHOTOGRAPHS",
    ...safePhotographs.map((photo, index) => `${index + 1}. ${photo.type}\n${photo.url}`),
    "",
    "Links expire after 24 hours.",
    "",
    `Enquiry ID: ${details.enquiryId}`,
  ].join("\n");

  return {
    subject: `New portrait enquiry — ${details.customerName}`,
    html,
    text,
  };
}
