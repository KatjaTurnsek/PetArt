import { EMAIL_BRAND, emailLayout, escapeEmailHtml } from "./emailStyles.ts";

/**
 * Pet Art with Heart — Artist enquiry notification.
 *
 * A readable overview of the customer's portrait request,
 * with temporary links to the private composition preview
 * and original reference photographs.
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
  compositionPreviewUrl?: string | null;
}

interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" &&
      value !== null &&
      !Array.isArray(value)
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

/**
 * Allows secure hosted URLs and local development URLs.
 */
function isSafeUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" ||
      (
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    );
  } catch {
    return false;
  }
}

function choiceLabel(value: unknown): string {
  if (value === null) return "None";
  if (typeof value !== "string") return displayValue(value);
  return value.replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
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

/**
 * Creates a dedicated section for the customer's
 * assembled portrait composition.
 */
function compositionSection(url: string | null): string {
  if (!url) return "";

  const { colors } = EMAIL_BRAND;

  return `
    ${sectionHeading("Portrait composition")}

    <table role="presentation" width="100%"
      cellpadding="0" cellspacing="0"
      style="background:${colors.panel};">
      <tr>
        <td style="padding:22px;">

          <p style="color:${colors.heading};
            font-size:16px;margin:0 0 10px;">
            The customer's portrait vision
          </p>

          <p style="font-size:14px;color:${colors.body};
            line-height:1.6;margin:0 0 20px;">
            View the assembled composition, including the
            pet arrangement, selected background and any
            decorative frame.
          </p>

          <table role="presentation"
            cellpadding="0" cellspacing="0">
            <tr>
              <td style="background:${colors.heading};
                border-radius:4px;">
                <a href="${escapeEmailHtml(url)}"
                  style="display:inline-block;
                  padding:14px 24px;
                  font-family:Arial,Helvetica,sans-serif;
                  font-size:14px;font-weight:bold;
                  color:#ffffff;text-decoration:none;">
                  View portrait composition
                </a>
              </td>
            </tr>
          </table>

          <p style="font-size:12px;color:${colors.muted};
            line-height:1.5;margin:16px 0 0;">
            This is a composition reference created by the
            customer, not the finished commissioned painting.
          </p>

        </td>
      </tr>
    </table>
  `;
}

export function createArtistNotification(
  details: ArtistNotificationDetails,
): EmailContent {
  const { colors } = EMAIL_BRAND;

  const choices = details.portraitChoices;
  const canvas = asRecord(choices.canvas);
  const background = asRecord(choices.background);
  const framing = asRecord(choices.framing);
  const backgroundPreference = choices.backgroundPreference ?? background.type;
  const backgroundLabels: Record<string, string> = { original: "Keep original background", softened: "Softened background", blurred: "Softened background", neutral: "Mottled background", personal: "Personal scenery", custom: "Personal scenery" };
  const backgroundDescription = typeof backgroundPreference === "string" && Object.hasOwn(backgroundLabels, backgroundPreference)
    ? backgroundLabels[backgroundPreference]
    : choiceLabel(backgroundPreference);
  const backgroundNote = typeof choices.backgroundNote === "string" ? choices.backgroundNote.trim() : "";

  const subjects = Array.isArray(choices.subjects)
    ? choices.subjects.map(asRecord)
    : [];

  const petNames = subjects
    .map((subject) => subject.name)
    .filter(
      (name): name is string =>
        typeof name === "string" &&
        name.trim().length > 0,
    );

  const canvasSize = typeof canvas.width === "number" &&
      typeof canvas.height === "number"
    ? `${canvas.width} × ${canvas.height} cm`
    : "Not specified";

  const petDescription = petNames.length > 0
    ? petNames.join(", ")
    : "Not specified";

  const safePhotographs = details.photographs.filter(
    (photo) => isSafeUrl(photo.url),
  );

  const safeCompositionUrl = details.compositionPreviewUrl &&
      isSafeUrl(details.compositionPreviewUrl)
    ? details.compositionPreviewUrl
    : null;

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
      `,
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
              ${
      detailRow(
        "Number of pets",
        displayValue(choices.numberOfPets),
      )
    }
              ${detailRow("Canvas size", canvasSize)}
              ${
      detailRow(
        "Canvas shape",
        choiceLabel(canvas.shape),
      )
    }
              ${
      detailRow(
        "Background",
        backgroundDescription,
      )
    }
              ${
      detailRow(
        "Frame",
        choiceLabel(framing.selectedFrame),
      )
    }
              ${
      detailRow(
        "Artist advice requested",
        displayValue(choices.wantsAdvice),
      )
    }
            </table>
          </td>
        </tr>
      </table>

      ${backgroundNote ? `${sectionHeading("Background notes")}<p style="white-space:pre-wrap;overflow-wrap:anywhere;">${escapeEmailHtml(backgroundNote)}</p>` : ""}

      ${sectionHeading("Customer message")}

      <div style="border-left:3px solid ${colors.accent};
        padding:4px 0 4px 18px;
        color:${colors.body};white-space:pre-wrap;">
        ${
      escapeEmailHtml(
        details.customerMessage || "No message provided.",
      )
    }
      </div>

      ${compositionSection(safeCompositionUrl)}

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
        Private image links expire after 24 hours.
      </p>

      ${sectionHeading("Enquiry reference")}

      <p style="font-size:12px;color:${colors.muted};
        overflow-wrap:anywhere;">
        ${escapeEmailHtml(details.enquiryId)}
      </p>
    `,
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
    `Canvas shape: ${choiceLabel(canvas.shape)}`,
    `Background: ${backgroundDescription}`,
    `Frame: ${choiceLabel(framing.selectedFrame)}`,
    `Artist advice requested: ${displayValue(choices.wantsAdvice)}`,
    "",
    ...(backgroundNote ? ["BACKGROUND NOTES", backgroundNote, ""] : []),
    "CUSTOMER MESSAGE",
    details.customerMessage || "No message provided.",
    "",
    ...(safeCompositionUrl
      ? [
        "PORTRAIT COMPOSITION",
        "View the customer's assembled portrait:",
        safeCompositionUrl,
        "",
      ]
      : []),
    "REFERENCE PHOTOGRAPHS",
    ...safePhotographs.map(
      (photo, index) => `${index + 1}. ${photo.type}\n${photo.url}`,
    ),
    "",
    "Private image links expire after 24 hours.",
    "",
    `Enquiry ID: ${details.enquiryId}`,
  ].join("\n");

  return {
    subject: `New portrait enquiry — ${details.customerName}`,
    html,
    text,
  };
}
